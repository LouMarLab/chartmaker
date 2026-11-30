# Research A — Planned vs Actual PSR-Hours workbook

Source: `sample-data/Planned_vs_Actual_PSR-Hours_fixed.xlsx` (company data, never committed).
Everything below was produced by the scripts in `tools/research/A/` (run from the repo root with
`python3 -I tools/research/A/<script>.py`; set `RESEARCH_CACHE` to a scratch directory to keep the
pickle cache out of the repo). Golden files are in `docs/research/golden/` and contain only derived
aggregates, cell references, codes, names and chart metadata — no raw row dumps.

| Script | Purpose | Output |
|---|---|---|
| `common.py` | load values + formulas (openpyxl), cell-kind classifier | cache outside repo |
| `blocks.py` | locate sub-team blocks by pattern (`D=Week 1`), pair S-code rows | — |
| `team_sheets.py` | block geometry, label traps, cell kinds, totals reconciliation, dashboard KPIs | `golden/pva-team-sheets.json` |
| `raw_profile.py` | profile of every `Raw Data (Parsed)` column + side table | stdout |
| `pva_vs_raw.py` | join team-sheet cells to PSR Code rows (positional vs label mapping) | stdout |
| `review_rederive.py` | re-derive every `610-690 Review` metric, three mapping modes, compare | `golden/pva-review.json` |
| `cumulative_sheets.py` | audit the nine `6x0 Project Cumulative Data` sheets | `golden/pva-cumulative-sheets.json` |
| `chart_inventory.py` | parse all 237 `xl/charts/chart*.xml` + drawing anchors | `golden/pva-chart-inventory.csv`, `golden/pva-charts.json` |
| `chart_patterns.py` | classify charts into kinds, distinct styling, ref validation | `golden/pva-chart-patterns.json` |
| `calendar_build.py` | report index → ISO weeks → dates | `golden/pva-calendar.json` |
| `raw_checks.py` | PSR hierarchy/roll-up/period/Prod% checks, name drift, team union | `golden/pva-raw-checks.json` |
| `render_tables.py` | renders the markdown tables in this document from the golden files | stdout |

---

## 0. Executive summary (the facts that change the design)

1. **The "week label ≠ position" trap is the opposite of what §4.2 says.** On sheets `610` and `620`
   the sub-block header labels skip `Week 42`/`Week 43` (positions 42..50 are labelled 44..52), and a
   join of every cell to `Raw Data (Parsed)` proves the **labels are right and the positions are not**:
   column AS holds report week 44 and AT holds report week 45; report weeks 42 and 43 are simply
   **absent** from 610/620 (0 mismatches by label vs 85 mismatches by position, all at positions 42/43
   of 610/620). On sheets 630…700 labels and positions agree (Week 1…52 in D…BC). The `ALL TABLES`
   header on 610/620 is wrong in a *different* way (positions 44..50 labelled 46..52, so the data
   at positions 42/43 is labelled "Week 42"/"Week 43" although it is report 44/45).
   → Parse by **label** (= report index); keep position; flag PVA-14 "label/position disagree" and a
   new "report weeks missing from sheet" finding (610/620: reports 42, 43).
2. **The `610-690 Review` is a two-vintage report.** Its *formula* columns (hours, ratios, % columns,
   W40–43, weekly totals) recalculate on the current cells **positionally** (slot = column, D = 1,
   W14 = Q, W36 = AM, "W40–43" = AQ:AT). Its *hard-coded* columns (ratings, negative pairs, active
   pairs, sheet-level 0-Planned %, active teams, S-code status, rationale texts) were computed on a
   snapshot whose data ended at **report week 43** (630…700 have since gained W44–W45; 610/620 had
   W42–43 overwritten by W44–45). Every headline value in §4.2 reproduces exactly once this is known
   (§3.10). All **62 ratings reproduce** with the same rule on both vintages.
3. **The "shaded gap" charts in the workbook are not stacked areas.** Sub-team/ALL-TABLES charts are
   line charts with **up/down bars** (orange `#F4B183` = Actual > Planned, green `#A9D18E` = Actual <
   Planned); the S-code cumulative charts are **stacked columns** (gap 70, overlap 100: invisible
   baseline + green `#70AD47` "Planned > Actual" + red `#E53935` "Actual > Planned") under two lines.
   No `areaChart` exists in the workbook.
4. `Productivity Report` contains **no charts** (11 text cells only). `TEMP Dashboard` has 86 charts but
   only partly matches the grid described in §4.2 and misplaces two charts (640 charts in the 630 band).
5. Report dates are **not** always Tuesday (Tue 15, Wed 19, Thu 10, Fri 1).
6. Sheet `700` has no Actuals at all (6,240 blank cells, every Total Actual `#N/A`); block `747` is
   **well-formed** in this file — the "duplicated, misaligned S-code rows" of §4.2 are not present.
7. Five `6x0 Project Cumulative Data` sheets (630–670, 690) have **no cached values** for their
   cumulative Planned/Actual rows (520 formula cells each) and stale helper rows; `fullCalcOnLoad=1`
   is set. Any reader that trusts cached values gets blanks there → compute from the team sheets.

---

## 1. Workbook inventory

23 sheets (`xl/workbook.xml`; `calcPr fullCalcOnLoad="1"`; also contains `xl/python.xml` — a
Python-in-Excel init script, no Python cells used — one table `RawData`, two comment parts).

| Sheet | State | Used range | Formulas | Drawing / charts | Purpose |
|---|---|---|---:|---|---|
| 610 | visible | A1:BO132 | 974 | 15 | team sheet, 8 sub-team blocks + ALL TABLES + dashboard |
| 620 | visible | A1:BO55 | 412 | 10 | 3 blocks |
| 630 | visible | A1:BQ130 | 1,014 | 15 | 8 blocks |
| 640 | visible | A1:BQ145 | 1,114 | 16 | 9 blocks |
| 650 | visible | A1:BQ145 | 1,114 | 16 | 9 blocks |
| 660 | visible | A1:BQ130 | 1,014 | 15 | 8 blocks |
| 670 | visible | A1:BQ130 | 1,014 | 15 | 8 blocks |
| 680 | visible | A1:BQ55 | 514 | 10 | 3 blocks |
| 690 | visible | A1:BQ98 | 814 | 13 | 6 blocks |
| 700 | visible | A1:BQ347 | 2,610 | 26 | 24 fixed-price blocks (Planned only) |
| Raw Data (Parsed) | visible | A1:AI34109 | 0 | – | PSR long table (Excel table `RawData`, A1:Z34109) + side table AD1:AI46 |
| 610-690 Review | **hidden** | A1:P209 | 776 (9 array) | – | data-confidence report |
| Productivity Report | visible | B2:W44 | 0 | **none** | 11 static labels only |
| TEMP Dashboard | visible | A1:AZ442 | 0 | 86 | small-multiples grid (labels only in cells) |
| 610 … 680 Project Cumulative Data | hidden (8) | A1:BA48 (610), A1:BA34 (others) | 1,300 each | – | cumulative + shaded-gap helper rows |
| 690 Project Cumulative Data | visible | A1:BA34 | 1,300 | – | same |

Comments (author "Analyst", text "Recovered value: this code line is missing from the ship page …
Value = All Ships line minus the other ships"): `640!AP116:AS116` (648 S041 Planned, reports 39–42)
and `700!AE233:AH233`, `700!AC261`, `700!AH261` (748/751 S040). They mark the 10 `Derived = Yes` rows
of `Raw Data (Parsed)` (rows 18004, 19809, 20712, 21615, 22518, 22519, 29705, 30392, 31079, 31766).

---

## 2. Team sheets 610 … 700

### 2.1 Block pattern (all 10 sheets, verified by `team_sheets.py`)

Every sub-team block is exactly **13 rows** (header + 12 body rows), columns B…(last week column):

| Offset | B | C | D … |
|---|---|---|---|
| 0 (header) | `"612 - General Services"` (code, " - ", name; exceptions: `654 -  Hull …` double space, `754 T&C Marine Engineer` no dash) | `Weekly Direct` (59 blocks) or `Weekly Indirect (as reported)` (693, 697) | `Week 1`, `Week 2`, … |
| +1 | `S036` | `Planned` | values |
| +2 | (blank) | `Actual` | values |
| +3/+4 | `S037` | Planned / Actual | |
| +5/+6 | `S040` | Planned / Actual | |
| +7/+8 | `S041` | Planned / Actual | |
| +9/+10 | `S042` | Planned / Actual | |
| +11 | `Total` | `Total Planned` | formula |
| +12 | (blank) | `Total Actual` | formula |

The S-code is only in column B of the Planned row; the Actual row is the next row with C = `Actual`.
The S-code order is always S036, S037, S040, S041, S042 (one identical row layout in all 102 blocks).

Block header rows and spacing:

| Sheet | Sub-blocks | Header rows (column B) | Spacing | ALL TABLES header | Week columns |
|---|---:|---|---|---|---|
| 610 | 8 | 6, 21, 36, 51, 66, 81, 96, 111 | 15 | 128 | D..BA (50) |
| 620 | 3 | 4, 19, 34 | 15 | 51 | D..BA (50) |
| 630 | 8 | 4 … 109 | 15 | 126 | D..BC (52) |
| 640 | 9 | 4 … 124 | 15 | 141 | D..BC (52) |
| 650 | 9 | 4 … 124 | 15 | 141 | D..BC (52) |
| 660 | 8 | 4 … 109 | 15 | 126 | D..BC (52) |
| 670 | 8 | 4 … 109 | 15 | 126 | D..BC (52) |
| 680 | 3 | 4, 19, 34 | 15 | 51 | D..BC (52) |
| 690 | 6 | **3**, 17, 32, 47, 62, 77 | **14**, then 15 | 94 | D..BC (52) |
| 700 | 24 | 4, 18, …, 326 | **14** | 343 | D..BC (52) |

So blocks start at row 6 (610), 3 (690) or 4 (all others); there are 2 blank rows between blocks
(1 on sheet 700 and between 690's first two blocks); the ALL TABLES header is always 17 rows after the
last sub-block header. **Locate by pattern**: a row whose D cell is the text `Week 1` starts a block;
read the contiguous `Week N` labels to find the width; read rows until B and C are both empty.

`ALL TABLES` block: B = `"<team> – ALL TABLES"` (U+2013 en dash), C = `Weekly total`, header labels in
D…; the four body rows carry their label in **column B** (not C): `Total Planned`, `Total Actual`,
`Cumulative Planned`, `Cumulative Actual`.

`B1` = `Dashboard & charts →` on all ten sheets. Columns BB/BC are empty on 610/620.

### 2.2 Formulas

* Block totals (rows +11/+12), e.g. `610!AN17`:
  `=IF(COUNTIFS($C7:$C16,"Planned",AN7:AN16,"<>")=0,NA(),SUMIF($C7:$C16,"Planned",AN7:AN16))`
  (Actual analogue). ⇒ `#N/A` when every S-code cell of that column is blank (future weeks), else the
  sum of the numeric cells. Sheet 700 Total Actual: `=IF(COUNT(D6,D8,D10,D12,D14)=0,NA(),SUM(…))`.
* **Hard-coded total cells** (values, not formulas; all reconcile): the two most recently appended
  week columns of every block — `AS/AT` on 610 (32 cells) and 620, `AU/AV` on 630…700 — plus the whole
  621 block total rows `620!D15:AT16` (94 cells on 620 in total). This is the footprint of the later
  W44–W45 update (see §3.10).
* ALL TABLES, e.g. `610!D129`:
  `=IF(COUNTIFS($C$7:$C$121,"Planned",D$7:D$121,"<>")=0,NA(),SUMIF($C$7:$C$121,"Planned",D$7:D$121))`;
  cumulative `610!D131 = IF(ISNUMBER(D129),SUMIF($D129:D129,">-1E+99"),NA())` (running sum, `#N/A`
  once the weekly total is `#N/A`). 700 Total Actual: `COUNT`/`SUM(IFERROR(D16,0),…)` over the 24
  block Total Actual cells.
* Reconciliation (PVA-15/PVA-24 rebuilt with Excel semantics): **0 differences** on all 10 sheets
  for block totals, ALL TABLES totals and cumulative rows (tolerance 0.5 h).

### 2.3 Dashboard area (right of the blocks)

610/620: labels in `BD`, values in `BH`; 630…700: labels in `BF`, values in `BJ`.
`BD1/BF1 = "DASHBOARD – 610"`, row 2 a note (700: "… Actual hours are currently missing from all 24
tables."), row 4 headers `Metric | Value`, rows 5–10:

| Row | Metric | Formula (610 version; 630+ use BJ and D:BC) | 610 value |
|---|---|---|---|
| 5 | Total planned (hrs) | `=IFERROR(SUMIF($D$129:$BA$129,">-1E+99"),0)` | 311,474 |
| 6 | Total actual (hrs) | same on row 130 | 230,771 |
| 7 | Variance: actual – planned | `=BH6-BH5` | −80,703 |
| 8 | Planned ÷ Actual | `=IFERROR(BH5/BH6,"-")` | 1.3497 |
| 9 | Weeks actual > planned | `=SUMPRODUCT(--(IFERROR($D$130:$BA$130,0)>IFERROR($D$129:$BA$129,0)),--ISNUMBER($D$130:$BA$130))` | **`#VALUE!`** |
| 10 | Latest week with data | `=IFERROR(LOOKUP(2,1/ISNUMBER($D$129:$BA$129),$D$128:$BA$128),"-")` | `Week 43` |

* The broken KPI is at **`BH9` on 610/620** and **`BJ9` on 630…690** (9 cells, the only `#VALUE!` in
  the workbook). Cause: `IFERROR(range,0)` inside a non-array `SUMPRODUCT` is implicitly intersected
  in legacy evaluation → `#VALUE!`. On 700, `BJ6:BJ9` are the text `n/a`.
* Rebuilt (PVA-13, from the ALL TABLES rows, Actual numeric and > Planned with `#N/A`→0):
  610 32 of 43 weeks (longest streak 8, current 7); 620 30/43 (7, 0); 630 20/45 (4, 0);
  640 36/45 (18, 0); 650 31/45 (9, 0); 660 31/45 (13, 3); 670 25/45 (13, 1); 680 37/45 (13, 9);
  690 32/45 (13, 0). Stored in `pva-team-sheets.json → kpi_rebuild`.
* "Latest week with data" on 610/620 shows `Week 43` (ALL TABLES label) although the last column
  holds report 45 — a direct consequence of the header trap.

### 2.4 Week-header traps (every block where label ≠ position)

| Sheet | Block (header row) | Cells | Labels at positions | Missing labels |
|---|---|---|---|---|
| 610 | 612 (6), 613 (21), 614 (36), 615 (51), 616 (66), 617 (81), 618 (96), 619 (111) | `AS<hr>:BA<hr>` | positions 42..50 labelled 44..52 | 42, 43 |
| 610 | 610 – ALL TABLES (128) | `610!AU128:BA128` | positions 44..50 labelled 46..52 | 44, 45 |
| 620 | 621 (4), 623 (19), 624 (34) | `AS<hr>:BA<hr>` | positions 42..50 labelled 44..52 | 42, 43 |
| 620 | 620 – ALL TABLES (51) | `620!AU51:BA51` | positions 44..50 labelled 46..52 | 44, 45 |
| 630…700 | all 77 blocks | – | Week 1..52 in D..BC, no trap | – |

No duplicated labels anywhere. Data extent: 610/620 S-code rows end at position 43 (= report 45);
630…700 end at position 45 (= report 45). Charts take their category labels from these header rows,
so the 610/620 charts are labelled inconsistently (sub-block charts show "Week 44/45", ALL TABLES
charts show "Week 42/43" for the same two points).

### 2.5 Blank / 0 / negative / error / text counts (S-code rows, within the week columns)

| Sheet | Planned blank / 0 / >0 / <0 | Actual blank / 0 / >0 / <0 | `#N/A` in block totals (P / A) | `#N/A` sheet total | `#VALUE!` |
|---|---|---|---|---:|---:|
| 610 | 480 / 1,053 / 459 / 8 | 480 / 1,006 / 510 / 4 | 56 / 56 | 140 | 1 (BH9) |
| 620 | 198 / 452 / 100 / 0 | 198 / 443 / 109 / 0 | 21 / 21 | 70 | 1 (BH9) |
| 630 | 496 / 1,149 / 427 / 8 | 496 / 1,161 / 417 / 6 | 56 / 56 | 140 | 1 (BJ9) |
| 640 | 778 / 1,147 / 400 / 15 | 778 / 1,142 / 419 / 1 | 63 / 63 | 154 | 1 |
| 650 | 748 / 1,298 / 291 / 3 | 748 / 1,250 / 341 / 1 | 106 / 106 | 240 | 1 |
| 660 | 763 / 1,084 / 231 / 2 | 763 / 1,087 / 229 / 1 | 99 / 99 | 226 | 1 |
| 670 | 686 / 1,101 / 288 / 5 | 686 / 1,069 / 324 / 1 | 99 / 99 | 226 | 1 |
| 680 | 376 / 341 / 61 / 2 | 376 / 306 / 98 / 0 | 64 / 64 | 156 | 1 |
| 690 | 420 / 987 / 152 / 1 | 420 / 951 / 186 / 3 | 54 / 54 | 136 | 1 |
| 700 | 3,278 / 2,718 / 239 / 5 | **6,240 / 0 / 0 / 0** | 389 / **1,248** | 1,755 | 0 |

No text and no error values occur inside any S-code (numeric) slot. `#N/A` occurs only in formula
total rows (block totals, ALL TABLES) — always "no S-code value in this column", i.e. future weeks
on 610…690, plus every Actual total on 700. Every ALL TABLES row on 610…690 has exactly 7 `#N/A`
(positions 44–50 on 610/620, 46–52 on 630+).

Blank-pattern facts (first/last non-blank position per S-code row; `team_sheets.py → scode_first_last_position`):
S036 rows run 1–37 (raw S036 stops at report 37); S042 rows start at position 20 (raw S042 starts at
report 20) except 621 (zero-filled from 1); 699 starts at 13; 669 at 25 (except S040); 12 of the 700
blocks start at 33; codes absent from the PSR (658, 668, 674, 683, 754, 3 × 700 blocks) have values only
at positions 44–45 (zeros pasted by the W44–45 update). Leading blanks therefore mean "code/hull not yet
in the PSR", not zero.

### 2.6 Sheet 700 specifics

* 24 blocks (711–719, 741–749, 751–756), spacing 14, **Actual rows entirely blank** (6,240 cells),
  every Total Actual and the ALL TABLES Total/Cumulative Actual = `#N/A`; the PSR has no Actual for
  fixed-price lines either (`Overall Actual`/`Period Actual` blank on all 4,168 FIXED PRICE rows).
* Planned matches PSR `Period Progress` (2,938 matches, 0 mismatches). Total planned 349,230 (`700!BJ5`).
* **Block 747 (rows 214–226) is well-formed**: header `747 - Inergen System TKEY`, S036/S037 Planned from
  D, S040/S041/S042 Planned from AJ (position 33) to AV (45), totals correct. The same "starts at 33"
  layout occurs in 12 blocks. The "duplicated, misaligned S-code rows" described in §4.2 do not exist
  in this `_fixed` file. 747's oddity is in the PSR instead: S038 reports it as "Novec Firefighting
  Contract" (name drift, §7). Keep the defensive parsing anyway (pattern match per row, stop at blank).
* Blocks 754, 755 (S037) and 756 contain only zeros at positions 44–45 and have no PSR rows (754 is not
  in the PSR at all).

---

## 3. `610-690 Review` — reverse-engineered

### 3.1 Layout

| Range | Content |
|---|---|
| A1 | title `610–690 \| TRENDS & DATA CONFIDENCE` |
| A2:J3 | KPIs: `A3 =SUM(C37:C98)` Planned, `D3 =SUM(D37:D98)` Worked, `G3 =A3/D3`, `J3 =SUM(L37:L98)/SUM(M37:M98)` (recent) |
| A6:A13 | narrative (A7 is a formula; others static text) |
| J6:J11 | "How to interpret" incl. the rating rules (J9 Good, J10 High review, J11 Review/Insufficient/No evidence/Not comparable) |
| A15:N25 | 01 Sheet comparison (9 rows) |
| A27:N33 | 02 S-code comparison (5 rows) |
| A35:N98 | 04 All 62 workstreams (rows 37–98), L99:M99 totals |
| A102:A105 | 05 Weekly evidence & source audit text |
| A108:E151 | weekly totals, weeks 1–43 |
| H108:P162 | negative-pair register, 54 rows |

`A7 ="TIMING | W14+W36 account for "&TEXT((B122+B144)/A3,"0.0%")&" of Planned hours. Excluding those weeks, Planned/worked is "&TEXT((A3-B122-B144)/(D3-C122-C144),"0.0%")&" …"`
→ uses the weekly-totals rows for week 14 (row 122) and week 36 (row 144).

### 3.2 Which cells are formulas and which are hard-coded

| Table | Formula columns (recalculate on current cells) | Hard-coded columns (snapshot through report 43) |
|---|---|---|
| Workstreams (37–98) | C Planned, D Worked, E ratio, F W−P, H 0-Planned %, I W14+36 %, L/M W40–43 | A, B, **G rating**, **J negative pairs**, **K active pairs**, N rationale |
| Sheets (17–25) | C, D, E, F, G recent ratio, I (array), J (=SUMIF of J37:J98), L, M | B scope, **H 0-Planned %**, **K active teams**, N note |
| S-codes (29–33) | C, D, E, F | **G status**, **J**, **K**, N (H, I, L, M empty) |
| Weekly (109–151) | B, C, D, E | A week number |
| Register (109–162) | – | all of H:P |

Exact per-workstream formulas (row 37, 612):
* `C37 =SUM('610'!D7:BA7)+SUM('610'!D9:BA9)+SUM('610'!D11:BA11)+SUM('610'!D13:BA13)+SUM('610'!D15:BA15)` (D:BA on 610/620, **D:BC** on 630–690)
* `E37 =IF(D37=0,"n/a",C37/D37)`; `F37 =D37-C37`
* `H37 =IF(D37>0,(SUMIFS(<Actual row>,<Planned row>,0,<Actual row>,">0") + … 5 S-codes)/D37,0)`
* `I37 =IF(C37<=0,0,('610'!Q7+'610'!AM7+ … 5 S-codes)/C37)` — **Q = slot 14, AM = slot 36**
* `L37 =SUM('610'!AQ7:AT7)+…` / `M37` — **AQ:AT = slots 40–43**
* Sheet rows: `C17 =SUMIF(A37:A98,A17,C37:C98)`, `E17 =IFERROR(C17/D17,0)`, `G17 =IFERROR(L17/M17,0)`,
  `I17 {=IFERROR(SUMPRODUCT((A37:A98=A17)*C37:C98*I37:I98)/C17,0)}`.
* S-code rows: `C29 = Σ SUM('<sheet>'!D<r>:BA|BC<r>)` over the 62 Planned rows of that S-code.
* Weekly rows: `B109 =SUM('610'!D7,'610'!D9,…)` = every S-code Planned cell of column D on all nine sheets.

### 3.3 Definitions (exact)

* **Workstream** = one sub-team block (not ALL TABLES) on sheets 610…690: 8+3+8+9+9+8+8+3+6 = **62**.
  Sheet 700 is not in the Review.
* **Slot** = one S-code × week **column position** (D = 1 … BC = 52). 62 × 5 × 52 = **16,120** pair
  slots. On 610/620 slots 51–52 do not exist (BB/BC empty) and are counted as blank.
  Slot ≠ report week on 610/620 for slots ≥ 42 (§2.4); the Review ignores this.
* **Planned / Worked** = sum of numeric cells (negatives kept, blanks ignored).
* **Zero-Planned worked %** = Σ Actual where Planned = 0 (numeric zero, not blank) **and** Actual > 0,
  ÷ total Worked (incl. negatives); 0 when Worked ≤ 0. Sheet level (H17:H25, hard-coded) = same
  formula pooled over the sheet's slots (Σ numerators ÷ Σ Worked), on the W1–43 snapshot.
* **W14+36 Planned %** ("spike share") = (Planned@slot14 + Planned@slot36) ÷ Planned; 0 when Planned ≤ 0.
  Sheet level = Σ(C·I)/C = Σ spike Planned ÷ Σ Planned.
* **Recent (W40–43)** = slots 40–43 (columns AQ:AT) on every sheet — fixed columns, not "the last four
  reported weeks". Recent ratio = ΣP ÷ ΣW of those slots.
* **Negative pair** = slot with Planned < 0 **or** Actual < 0.
* **Active pair** ("nonzero S-code/week pair") = slot with Planned ≠ 0 **or** Actual ≠ 0 (numeric).
* **Active team** (K17:K25) = workstream whose rating is not "No evidence".
* **One-sided blank** = exactly one of Planned/Actual blank in a slot that lies between the first and
  last slot where either is non-blank (leading/trailing both-blank slots excluded).
* **Internal gap** = both blank in a slot between the first and last non-blank slot of that S-code row.
* **Non-numeric** = any non-blank, non-number in a Planned/Actual slot (`#N/A`, `#VALUE!`, text).
* Result (A105): 16,120 slots; **0 one-sided blanks; 0 internal gaps; 0 non-numeric** — reproduced
  (11,065 non-blank slots). Note: if slots are mapped to report index (the correct mapping), 610/620 get
  **88 internal gaps** (reports 42–43 missing in 11 workstreams).

### 3.4 Rating rule (order of evaluation) — reproduces all 62

1. **No evidence** — every slot blank ("Both measures blank…") or no nonzero value ("All recorded hours are zero").
2. **Not comparable** — code in list {693, 697} (indirect, "as reported").
3. **Insufficient** — active pairs < 10 **or** Worked ≤ 0.
4. **High review** — 0-Planned worked % > 20% **or** W14+36 % > 50% **or** any one-sided blank, internal gap or non-numeric.
5. **Good** — (active ≥ 10, Worked > 0 already true) **and** negative pairs = 0 **and** 0-Planned % ≤ 5% **and** W14+36 % ≤ 25% (and no audit defects, already excluded by 4).
6. **Review** — everything else.

Order evidence: 693 (100% zero-planned) and 697 would be High review → Not comparable precedes High
review. 657 (W14+36 = 100%), 659 and 669 (0-Planned = 100%) are Insufficient → Insufficient precedes
High review. 631 (7 active) and 699 (4 active) Insufficient. Thresholds are strict `>` for High review and
`≤` for Good, matching J9/J10. **§8.2 PVA-11 agrees with the workbook** in order and thresholds; the
only refinements: "no worked hours" = total Worked ≤ 0; "nonzero pairs" = Planned ≠ 0 OR Actual ≠ 0
(not "both present"); the No-evidence sub-reason "blank" for 621 cannot be derived from the current
cells (621 holds 172 zeros, pasted later) — use "code absent from the PSR or all slots blank".

Ratings: Review 35, High review 12, Good 2 (619, 642), No evidence 6 (621, 652, 658, 668, 674, 683),
Insufficient 5 (631, 657, 659, 669, 699), Not comparable 2 (693, 697).
The S-code "Review status" (G29:G33) is **not** this rule (S036 would be High review: 38% zero-Planned,
83% spike); it is an analyst judgement — reproduce it as static text.

### 3.5 Headline values (all reproduced, `review_rederive.py`)

| Value | Workbook | Re-derived |
|---|---|---|
| Planned (A3) | 2,062,590 | 2,062,590 |
| Worked (D3) | 1,682,592 | 1,682,592 |
| Planned / Worked (G3) | 1.225840845552576 | identical |
| Recent W40–43 (J3) | 0.8766611273054186 (160,898 / 183,535) | identical (slot-positional) |
| W14+W36 share | 32.7% (673,566 / 2,062,590) | 32.66% |
| Ex-spike ratio | 85.8% ((2,062,590−673,566)/(1,682,592−64,416)) | 85.84% |
| Negative pairs | 54 | 54 |
| Active pairs Σ | 2,782 (S-code K29:K33) | 2,782 on W1–43 snapshot (2,884 on all weeks) |
| Slot audit | 16,120 / 0 / 0 / 0 | 16,120 / 0 / 0 / 0 |

Recent-window alternatives (golden `recent_alternatives`): by report index W40–43 = 144,588 / 164,116 =
**0.8810**; last four reported weeks (W42–45) = 152,315 / 151,612 = **1.0046**. PVA-12 as written in the
spec ("last 4 reported weeks") does **not** produce the workbook's 0.8767 — provide a "workbook-compatible"
fixed-slot mode for the golden test and the report-index mode as the app default.

### 3.6 Per-sheet (row 17–25)

| Sheet | Scope | Planned | Worked | P/W | W−P | Recent ratio | 0-Planned worked % (wb, snapshot W1–43) | same, all weeks | W14+36 % | Neg pairs | Active teams | W40–43 P | W40–43 W |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 610 | 8 workstreams | 311,474 | 230,771 | 1.3497 | -80,703 | 0.6710 | 7.52% | 7.47% | 45.19% | 9 | 8 | 23,168 | 34,525 |
| 620 | 3 workstreams | 34,831 | 22,634 | 1.5389 | -12,197 | 1.9820 | 9.18% | 8.61% | 42.82% | 0 | 2 | 5,827 | 2,940 |
| 630 | 8 workstreams | 363,694 | 315,667 | 1.1521 | -48,027 | 0.9826 | 1.51% | 1.45% | 16.14% | 11 | 8 | 30,801 | 31,347 |
| 640 | 9 workstreams | 291,674 | 306,388 | 0.9520 | 14,714 | 0.7599 | 2.36% | 3.17% | 14.10% | 16 | 9 | 24,136 | 31,761 |
| 650 | 9 workstreams | 310,475 | 266,798 | 1.1637 | -43,677 | 0.9838 | 10.97% | 10.52% | 28.87% | 4 | 7 | 26,661 | 27,101 |
| 660 | 8 workstreams | 183,758 | 121,209 | 1.5160 | -62,549 | 0.8289 | 5.44% | 7.91% | 46.08% | 3 | 7 | 8,289 | 10,000 |
| 670 | 8 workstreams | 326,271 | 216,910 | 1.5042 | -109,361 | 0.7745 | 6.85% | 8.84% | 43.35% | 6 | 7 | 21,644 | 27,944 |
| 680 | 3 workstreams | 33,588 | 48,076 | 0.6986 | 14,488 | 0.5922 | 46.91% | 45.41% | 52.63% | 2 | 2 | 1,930 | 3,259 |
| 690 | 6 workstreams | 206,825 | 154,139 | 1.3418 | -52,686 | 1.2582 | 12.94% | 12.44% | 40.92% | 3 | 6 | 18,442 | 14,658 |

Spec check for 610: 311,474 / 230,771 / 1.3497 / −80,703 / 0.6710 / **7.52%** (hard-coded, W1–43
snapshot; 7.47% on current cells) / 45.19% / 9 / 8 — all reproduced.

### 3.7 S-code comparison (rows 29–33)

| S-code | Planned | Worked | P/W | W−P | Neg pairs | Active pairs (wb, W1–43) | Active pairs (all wks) | 0-Planned worked % | W14+36 % | W40–43 P / W | first–last slot | Workbook status |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| S036 | 326,964 | 97,108 | 3.3670 | -229,856 | 14 | 371 | 371 | 38.05% | 83.43% | 0 / 0 | 1–37 | Review |
| S037 | 318,204 | 201,395 | 1.5800 | -116,809 | 19 | 614 | 634 | 19.45% | 50.73% | 20,395 / 21,732 | 1–45 | Review |
| S040 | 982,305 | 936,630 | 1.0488 | -45,675 | 17 | 1226 | 1249 | 3.61% | 22.59% | 45,966 / 56,790 | 1–45 | Review |
| S041 | 434,253 | 446,679 | 0.9722 | 12,426 | 3 | 556 | 613 | 4.64% | 3.94% | 94,537 / 105,013 | 1–45 | Review |
| S042 | 864 | 780 | 1.1077 | -84 | 1 | 15 | 17 | 82.44% | 39.47% | 0 / 0 | 1–45 | Insufficient |

Coverage text "All 62 workstreams" (B29:B33); notes (N29:N33) are static. S042 "Insufficient" is a judgement
("Very low volume; blank before W21 …" — actually blank before report 20).

### 3.8 All 62 workstreams (rows 37–98)

Columns "Active pairs (wb)" and the rating come from the W1–43 snapshot (they equal the workbook's
hard-coded K/G); every other column equals the workbook's live formula value. All 62 ratings match on
both vintages. All 49 numeric rationale texts (N) match the snapshot rounded values exactly
(e.g. 641 says "3% … at zero Planned" while live H56 = 6.25%).

| Review row | Sheet | Workstream | Planned | Worked | P/W | W−P | 0-Planned worked % | W14+36 % | Neg pairs | Active pairs (wb = snapshot W1–43) | Active pairs (all 45 wks) | W40–43 P / W | Rating | Rule fired |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| 37 | 610 | 612 - General Services | 47,187 | 38,470 | 1.2266 | -8,717 | 4.20% | 26.64% | 0 | 94 | 94 | 4,847 / 7,644 | Review | active, fails Good |
| 38 | 610 | 613 - Deckhouse Outfitting | 27,808 | 26,974 | 1.0309 | -834 | 2.79% | 30.60% | 0 | 63 | 63 | 3,495 / 4,382 | Review | active, fails Good |
| 39 | 610 | 614 - Accommodation Electrical | 14,216 | 13,427 | 1.0588 | -789 | 11.76% | 16.98% | 1 | 57 | 56 | 1,290 / 2,938 | Review | active, fails Good |
| 40 | 610 | 615 - Electrical Outfitting | 56,826 | 41,105 | 1.3825 | -15,721 | 6.55% | 54.50% | 0 | 69 | 69 | 1,803 / 2,369 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 41 | 610 | 616 - E/R & Machinery Outfitting | 38,978 | 25,984 | 1.5001 | -12,994 | 10.03% | 50.63% | 3 | 81 | 81 | 2,600 / 3,110 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 42 | 610 | 617 - Accommodations Outfitting Testing | 13,525 | 11,269 | 1.2002 | -2,256 | 6.12% | 7.50% | 1 | 48 | 48 | 1,348 / 1,306 | Review | active, fails Good |
| 43 | 610 | 618 - E/R & Machinery Final Outfitting | 96,580 | 58,857 | 1.6409 | -37,723 | 12.39% | 64.31% | 4 | 93 | 93 | 3,317 / 7,967 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 44 | 610 | 619 - Outfitting Testing | 16,354 | 14,685 | 1.1137 | -1,669 | 0.07% | 21.04% | 0 | 41 | 41 | 4,468 / 4,809 | Good | all Good conditions met |
| 45 | 620 | 621 - Final Outfitting Machinery | 0 | 0 | n/a | 0 | 0.00% | 0.00% | 0 | 0 | 0 | 0 / 0 | No evidence | all zero |
| 46 | 620 | 623 - Deck Machinery | 19,988 | 13,271 | 1.5061 | -6,717 | 6.37% | 41.70% | 0 | 63 | 64 | 3,475 / 1,882 | Review | active, fails Good |
| 47 | 620 | 624 - E/R Machinery Spaces | 14,843 | 9,363 | 1.5853 | -5,480 | 11.78% | 44.32% | 0 | 56 | 56 | 2,352 / 1,058 | Review | active, fails Good |
| 48 | 630 | 631 - General MFG Jigs | 1,158 | 707 | 1.6379 | -451 | 0.00% | 38.95% | 0 | 7 | 7 | 0 / 0 | Insufficient | <10 nonzero pairs or no worked hours |
| 49 | 630 | 632 - Large Panel Line - A | 85,262 | 71,296 | 1.1959 | -13,966 | 1.47% | 24.16% | 1 | 65 | 67 | 4,866 / 3,802 | Review | active, fails Good |
| 50 | 630 | 633 - Double Bottom Line - B | 82,761 | 55,257 | 1.4977 | -27,504 | 0.07% | 10.83% | 1 | 64 | 67 | 9,366 / 4,970 | Review | active, fails Good |
| 51 | 630 | 634 - Plate & Profile Cutting | 25,941 | 24,227 | 1.0707 | -1,714 | 2.02% | 16.51% | 4 | 88 | 90 | 1,978 / 2,419 | Review | active, fails Good |
| 52 | 630 | 635 - Web Line - C | 69,114 | 65,773 | 1.0508 | -3,341 | 0.61% | 18.38% | 1 | 61 | 64 | 6,070 / 7,429 | Review | active, fails Good |
| 53 | 630 | 637 - Bulkhead Line - D | 56,494 | 54,910 | 1.0288 | -1,584 | 2.37% | 14.94% | 1 | 56 | 58 | 3,333 / 6,800 | Review | active, fails Good |
| 54 | 630 | 638 - Curved Panel Prefab, Bending | 9,062 | 6,212 | 1.4588 | -2,850 | 2.11% | 17.82% | 2 | 55 | 57 | 790 / 786 | Review | active, fails Good |
| 55 | 630 | 639 - Curved Panel Line - F | 33,902 | 37,285 | 0.9093 | 3,383 | 3.13% | 4.89% | 1 | 52 | 54 | 4,398 / 5,141 | Review | active, fails Good |
| 56 | 640 | 641 - Section Assembly 1 - G0 | 44,207 | 53,263 | 0.8300 | 9,056 | 6.25% | 3.07% | 3 | 55 | 59 | 3,927 / 6,137 | Review | active, fails Good |
| 57 | 640 | 642 - GB Assembly 3 - I0 | 17,291 | 16,723 | 1.0340 | -568 | 0.68% | 15.84% | 0 | 27 | 29 | 2,437 / 3,554 | Good | all Good conditions met |
| 58 | 640 | 643 - Section Welding 3 - G0 | 43,752 | 49,642 | 0.8814 | 5,890 | 5.89% | 3.60% | 2 | 50 | 52 | 5,155 / 5,464 | Review | active, fails Good |
| 59 | 640 | 644 - GB Assembly 1 - H0 | 42,598 | 41,273 | 1.0321 | -1,325 | 1.03% | 27.01% | 2 | 56 | 58 | 1,676 / 2,557 | Review | active, fails Good |
| 60 | 640 | 645 - GBAssembly 2 - H0 | 39,792 | 39,523 | 1.0068 | -269 | 0.02% | 14.02% | 2 | 51 | 53 | 3,046 / 3,705 | Review | active, fails Good |
| 61 | 640 | 646 - GB Welding 1 - H0 | 35,230 | 35,208 | 1.0006 | -22 | 1.07% | 2.82% | 2 | 50 | 52 | 2,903 / 3,278 | Review | active, fails Good |
| 62 | 640 | 647 - GB Welding 2 - H0 | 31,746 | 31,860 | 0.9964 | 114 | 1.68% | 24.26% | 2 | 56 | 58 | 1,700 / 2,238 | Review | active, fails Good |
| 63 | 640 | 648 - GB Welding 3 - I0 | 15,235 | 14,752 | 1.0327 | -483 | 10.97% | 27.33% | 1 | 31 | 33 | 1,911 / 3,021 | Review | active, fails Good |
| 64 | 640 | 649 - Boundry Testing & Outfitting | 21,823 | 24,144 | 0.9039 | 2,321 | 1.59% | 25.31% | 2 | 54 | 56 | 1,381 / 1,807 | Review | active, fails Good |
| 65 | 650 | 651 - Structural Outfitting | 38,719 | 37,910 | 1.0213 | -809 | 3.81% | 5.73% | 1 | 78 | 84 | 5,270 / 5,324 | Review | active, fails Good |
| 66 | 650 | 652 - Hull Erection Welding 1 | 0 | 0 | n/a | 0 | 0.00% | 0.00% | 0 | 0 | 0 | 0 / 0 | No evidence | all zero |
| 67 | 650 | 653 - Hull Erection 2 | 109,915 | 105,559 | 1.0413 | -4,356 | 0.77% | 18.57% | 1 | 74 | 79 | 10,398 / 9,862 | Review | active, fails Good |
| 68 | 650 | 654 -  Hull Erection Welding 2 | 81,179 | 78,341 | 1.0362 | -2,838 | 2.51% | 8.27% | 1 | 82 | 88 | 8,869 / 8,943 | Review | active, fails Good |
| 69 | 650 | 655 - DCN's & RW | 58,994 | 23,856 | 2.4729 | -35,138 | 97.23% | 98.62% | 0 | 47 | 47 | 79 / 33 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 70 | 650 | 656 - Tank Testing | 20,798 | 21,132 | 0.9842 | 334 | 3.09% | 5.89% | 1 | 62 | 68 | 2,045 / 2,939 | Review | active, fails Good |
| 71 | 650 | 657 - Hull Erection Welding | 864 | 0 | n/a | -864 | 0.00% | 100.00% | 0 | 1 | 1 | 0 / 0 | Insufficient | <10 nonzero pairs or no worked hours |
| 72 | 650 | 658 - Hull Erection 2nd Shift | 0 | 0 | n/a | 0 | 0.00% | 0.00% | 0 | 0 | 0 | 0 / 0 | No evidence | all zero |
| 73 | 650 | 659 - Hull Erection Fitting | 6 | 0 | n/a | -6 | 0.00% | 100.00% | 0 | 1 | 1 | 0 / 0 | Insufficient | <10 nonzero pairs or no worked hours |
| 74 | 660 | 661 - Section Outfitting DBL, BHD | 31,243 | 16,459 | 1.8982 | -14,784 | 5.93% | 54.41% | 1 | 63 | 65 | 1,032 / 1,013 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 75 | 660 | 662 - Section Assembly Outfitting | 65,117 | 58,752 | 1.1083 | -6,365 | 6.81% | 34.27% | 1 | 56 | 58 | 6,259 / 7,009 | Review | active, fails Good |
| 76 | 660 | 663 - GB Outfitting | 33,110 | 21,658 | 1.5288 | -11,452 | 3.43% | 42.11% | 0 | 56 | 58 | 986 / 1,393 | Review | active, fails Good |
| 77 | 660 | 664 - GB Outfitting - Deckhouse | 10,646 | 582 | 18.2921 | -10,064 | 69.07% | 97.27% | 0 | 13 | 13 | 28 / 160 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 78 | 660 | 665 - Outfitting & Testing | 8,478 | 2,073 | 4.0897 | -6,405 | 21.47% | 82.07% | 0 | 32 | 34 | 144 / 161 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 79 | 660 | 667 - Section & GB Outfitting | 35,164 | 21,437 | 1.6403 | -13,727 | 12.97% | 40.12% | 1 | 37 | 38 | -160 / 16 | Review | active, fails Good |
| 80 | 660 | 668 - Outfitting Supervisor 2 | 0 | 0 | n/a | 0 | 0.00% | 0.00% | 0 | 0 | 0 | 0 / 0 | No evidence | all zero |
| 81 | 660 | 669 - T&M Turnkey Work | 0 | 248 | 0.0000 | 248 | 100.00% | 0.00% | 0 | 1 | 1 | 0 / 248 | Insufficient | <10 nonzero pairs or no worked hours |
| 82 | 670 | 671 - Paint Hall | 178,295 | 119,954 | 1.4864 | -58,341 | 3.40% | 42.40% | 1 | 61 | 63 | 9,110 / 11,635 | Review | active, fails Good |
| 83 | 670 | 672 - ER, Aft Tank Painting | 30,474 | 25,382 | 1.2006 | -5,092 | 15.73% | 37.36% | 0 | 60 | 64 | 2,582 / 3,350 | Review | active, fails Good |
| 84 | 670 | 673 - MD, DH, Shell Painting | 38,657 | 24,982 | 1.5474 | -13,675 | 12.35% | 47.36% | 3 | 57 | 61 | 3,467 / 4,617 | Review | active, fails Good |
| 85 | 670 | 674 - T&C Electrical | 0 | 0 | n/a | 0 | 0.00% | 0.00% | 0 | 0 | 0 | 0 / 0 | No evidence | all zero |
| 86 | 670 | 676 - Ship Services | 20,510 | 3,871 | 5.2984 | -16,639 | 100.00% | 100.00% | 0 | 18 | 18 | 0 / 0 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 87 | 670 | 677 - PSPC Grinding | 26,402 | 17,989 | 1.4677 | -8,413 | 9.27% | 21.12% | 1 | 52 | 54 | 2,062 / 2,419 | Review | active, fails Good |
| 88 | 670 | 678 - WBT P Painting | 18,833 | 13,657 | 1.3790 | -5,176 | 13.82% | 35.49% | 1 | 52 | 56 | 2,345 / 3,204 | Review | active, fails Good |
| 89 | 670 | 679 - WBT S Painting | 13,100 | 11,075 | 1.1828 | -2,025 | 5.37% | 25.66% | 0 | 42 | 46 | 2,078 / 2,719 | Review | active, fails Good |
| 90 | 680 | 681 - Deck/Cargo Equipment T&C | 8,314 | 19,796 | 0.4200 | 11,482 | 64.36% | 38.87% | 1 | 42 | 43 | 424 / 797 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 91 | 680 | 682 - Machinery Space Equipment T&C | 25,274 | 28,280 | 0.8937 | 3,006 | 32.14% | 57.16% | 1 | 52 | 56 | 1,506 / 2,462 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 92 | 680 | 683 - Electrical T&C | 0 | 0 | n/a | 0 | 0.00% | 0.00% | 0 | 0 | 0 | 0 / 0 | No evidence | all zero |
| 93 | 690 | 692 - CCOT/WBT Cleaning | 1,545 | 411 | 3.7591 | -1,134 | 18.98% | 74.56% | 1 | 10 | 10 | 0 / 0 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 94 | 690 | 693 - Logistics & Transportation | 0 | 7,088 | 0.0000 | 7,088 | 100.00% | 0.00% | 0 | 15 | 15 | 0 / 0 | Not comparable | indirect code in not-comparable list |
| 95 | 690 | 696 - Safety Railing | 16,697 | 13,357 | 1.2501 | -3,340 | 31.09% | 11.59% | 1 | 54 | 58 | 3,647 / 2,738 | High review | >20% zero-planned worked or >50% W14+36 or audit defect |
| 96 | 690 | 697 - Rigging & Transportation | 3,848 | 7,309 | 0.5265 | 3,461 | 8.58% | 4.31% | 0 | 32 | 32 | 0 / 0 | Not comparable | indirect code in not-comparable list |
| 97 | 690 | 698 - Scaffolding 2 | 184,662 | 125,901 | 1.4667 | -58,761 | 5.74% | 44.05% | 1 | 85 | 90 | 14,795 / 11,920 | Review | active, fails Good |
| 98 | 690 | 699 - Production Operations | 73 | 73 | 1.0000 | 0 | 0.00% | 34.25% | 0 | 4 | 4 | 0 / 0 | Insufficient | <10 nonzero pairs or no worked hours |

Spec checks: 612 = 47,187 / 38,470 / 4.20% / 26.64% / 0 neg / 94 active / Review ✓; 619 Good ✓;
655 97.23% / 98.62% High review ✓; 693, 697 Not comparable ✓; 621, 658, 668, 674, 683 No evidence (blank) ✓;
652 No evidence (all zero) ✓.

### 3.9 Negative-pair register (H109:P162)

54 rows, ordered sheet → block → S-code → slot; `N` = `'<sheet>!<col><Planned row>:<col><Actual row>'`;
`K` = slot number (= column position). Workbook `O` = "Adjustment review" and `P` = "Validate reversal /
correction; not automatically an error." for all 54. Split by the PVA-06 rule: **7 two-sided reversals**
(both negative) and **47 one-sided adjustments** (37 Planned-only, 10 Actual-only). By sheet: 640 16,
630 11, 610 9, 670 6, 650 4, 660 3, 690 3, 680 2. Register identical on all 54 rows (sheet, workstream,
S-code, slot, Planned, Actual, cell refs). No register entry lies on a trapped slot (the 610/620 entries are
at slots ≤ 41; the latest entry is slot 43 `660!AT84:AT85` on a 630+ sheet), so slot = report index for all 54.

| # | Sheet | Workstream | S-code | Slot | Planned | Actual | Cells | Class (rule) |
|---:|---|---|---|---:|---:|---:|---|---|
| 1 | 610 | 614 | S036 | 4 | -164 | -270 | `610!G37:G38` | two-sided reversal |
| 2 | 610 | 616 | S037 | 32 | -391 | 116 | `610!AI69:AI70` | one-sided adjustment |
| 3 | 610 | 616 | S040 | 15 | -37 | 100 | `610!R71:R72` | one-sided adjustment |
| 4 | 610 | 616 | S040 | 16 | -470 | -499 | `610!S71:S72` | two-sided reversal |
| 5 | 610 | 617 | S036 | 32 | -279 | 2 | `610!AI82:AI83` | one-sided adjustment |
| 6 | 610 | 618 | S036 | 22 | -1 | -1 | `610!Y97:Y98` | two-sided reversal |
| 7 | 610 | 618 | S040 | 16 | 335 | -3940 | `610!S101:S102` | one-sided adjustment |
| 8 | 610 | 618 | S040 | 37 | -95 | 934 | `610!AN101:AN102` | one-sided adjustment |
| 9 | 610 | 618 | S040 | 41 | -160 | 1267 | `610!AR101:AR102` | one-sided adjustment |
| 10 | 630 | 632 | S040 | 27 | 0 | -8 | `630!AD24:AD25` | one-sided adjustment |
| 11 | 630 | 633 | S040 | 25 | -231 | 0 | `630!AB39:AB40` | one-sided adjustment |
| 12 | 630 | 634 | S036 | 14 | -164 | 0 | `630!Q50:Q51` | one-sided adjustment |
| 13 | 630 | 634 | S037 | 20 | -20 | -20 | `630!W52:W53` | two-sided reversal |
| 14 | 630 | 634 | S041 | 15 | -7 | 0 | `630!R56:R57` | one-sided adjustment |
| 15 | 630 | 634 | S042 | 32 | 0 | -14 | `630!AI58:AI59` | one-sided adjustment |
| 16 | 630 | 635 | S037 | 23 | -32 | 0 | `630!Z67:Z68` | one-sided adjustment |
| 17 | 630 | 637 | S041 | 8 | -84 | -92 | `630!K86:K87` | two-sided reversal |
| 18 | 630 | 638 | S040 | 16 | 222 | -207 | `630!S99:S100` | one-sided adjustment |
| 19 | 630 | 638 | S041 | 11 | -1 | -1 | `630!N101:N102` | two-sided reversal |
| 20 | 630 | 639 | S037 | 14 | -148 | 0 | `630!Q112:Q113` | one-sided adjustment |
| 21 | 640 | 641 | S036 | 14 | -1584 | 0 | `640!Q5:Q6` | one-sided adjustment |
| 22 | 640 | 641 | S037 | 14 | -4814 | 0 | `640!Q7:Q8` | one-sided adjustment |
| 23 | 640 | 641 | S037 | 27 | 0 | -2 | `640!AD7:AD8` | one-sided adjustment |
| 24 | 640 | 643 | S036 | 14 | -1638 | 0 | `640!Q35:Q36` | one-sided adjustment |
| 25 | 640 | 643 | S037 | 14 | -4008 | 0 | `640!Q37:Q38` | one-sided adjustment |
| 26 | 640 | 644 | S036 | 14 | -583 | 0 | `640!Q50:Q51` | one-sided adjustment |
| 27 | 640 | 644 | S037 | 14 | -1632 | 0 | `640!Q52:Q53` | one-sided adjustment |
| 28 | 640 | 645 | S037 | 14 | -668 | 0 | `640!Q67:Q68` | one-sided adjustment |
| 29 | 640 | 645 | S040 | 12 | -503 | 733 | `640!O69:O70` | one-sided adjustment |
| 30 | 640 | 646 | S036 | 14 | -378 | 0 | `640!Q80:Q81` | one-sided adjustment |
| 31 | 640 | 646 | S037 | 14 | -1076 | 0 | `640!Q82:Q83` | one-sided adjustment |
| 32 | 640 | 647 | S036 | 14 | -17 | 0 | `640!Q95:Q96` | one-sided adjustment |
| 33 | 640 | 647 | S037 | 14 | -1835 | 0 | `640!Q97:Q98` | one-sided adjustment |
| 34 | 640 | 648 | S040 | 10 | -27 | 410 | `640!M114:M115` | one-sided adjustment |
| 35 | 640 | 649 | S037 | 14 | -372 | 0 | `640!Q127:Q128` | one-sided adjustment |
| 36 | 640 | 649 | S040 | 8 | -9 | 1 | `640!K129:K130` | one-sided adjustment |
| 37 | 650 | 651 | S037 | 14 | -127 | 0 | `650!Q7:Q8` | one-sided adjustment |
| 38 | 650 | 653 | S037 | 24 | 0 | -60 | `650!AA37:AA38` | one-sided adjustment |
| 39 | 650 | 654 | S037 | 14 | -4887 | 0 | `650!Q52:Q53` | one-sided adjustment |
| 40 | 650 | 656 | S037 | 14 | -138 | 0 | `650!Q82:Q83` | one-sided adjustment |
| 41 | 660 | 661 | S040 | 32 | 0 | -10 | `660!AI9:AI10` | one-sided adjustment |
| 42 | 660 | 662 | S040 | 33 | -180 | 0 | `660!AJ24:AJ25` | one-sided adjustment |
| 43 | 660 | 667 | S040 | 43 | -160 | 16 | `660!AT84:AT85` | one-sided adjustment |
| 44 | 670 | 671 | S040 | 17 | -1983 | 1580 | `670!T9:T10` | one-sided adjustment |
| 45 | 670 | 673 | S036 | 5 | -1 | 5 | `670!H35:H36` | one-sided adjustment |
| 46 | 670 | 673 | S037 | 29 | -2 | 0 | `670!AF37:AF38` | one-sided adjustment |
| 47 | 670 | 673 | S040 | 34 | -10 | 0 | `670!AK39:AK40` | one-sided adjustment |
| 48 | 670 | 677 | S040 | 36 | -801 | 60 | `670!AM84:AM85` | one-sided adjustment |
| 49 | 670 | 678 | S036 | 24 | 0 | -1 | `670!AA95:AA96` | one-sided adjustment |
| 50 | 680 | 681 | S036 | 16 | -160 | 24 | `680!S5:S6` | one-sided adjustment |
| 51 | 680 | 682 | S036 | 22 | -27 | 8 | `680!Y20:Y21` | one-sided adjustment |
| 52 | 690 | 692 | S036 | 13 | -1 | -1 | `690!P4:P5` | two-sided reversal |
| 53 | 690 | 696 | S037 | 27 | 0 | -8 | `690!AD35:AD36` | one-sided adjustment |
| 54 | 690 | 698 | S037 | 32 | 495 | -9 | `690!AI65:AI66` | one-sided adjustment |

### 3.10 Why two vintages — the reconstruction

* Active pairs (K), negative pairs (J), sheet 0-Planned % (H17:H25), active teams (K17:K25), S-code J/K,
  ratings and rationale texts are reproduced **exactly** when computed by report index over reports 1–43,
  with the two report weeks missing from 610/620 (42, 43) back-filled from `Raw Data (Parsed)` Code rows
  (Period Progress → Planned, Period Actual → Actual). Without the back-fill, 614 (57) and 623 (63) are off
  by one; without the W43 cut-off, 35 more workstreams differ.
* The live formula columns reproduce exactly on the current cells, positionally.
* Interpretation: the Review was generated when every sheet ended at report 43; later, reports 44–45 were
  pasted as values (hard-coded totals in AU/AV on 630+, AS/AT on 610/620) — appended on 630+ but written
  over the W42–43 columns on 610/620 with relabelled headers. The Review's own text still says "Source rows
  currently end at W43" (J8).
* Golden tests should therefore assert: formula columns from the workbook-positional computation; the
  hard-coded columns from the snapshot computation (`*_snapshot43` keys in `pva-review.json`).

---

## 4. `Raw Data (Parsed)` and the PSR mapping

### 4.1 Columns (34,108 data rows, A2:Z34109; Excel table `RawData`, style TableStyleLight9)

| Col | Header | Type / profile |
|---|---|---|
| A | Week | int 1–45 (report index), all rows |
| B | Report Week | text `2552 - 2601`, `2602` … `2645` (45 distinct) |
| C | Report Date | **text** `M/D/YYYY` (e.g. `1/6/2026`); 135 blank (all in report 40) |
| D | Ship | S035 (245 rows; reports 1 and 16 only), S036 (4,836), S037 (5,943), S038 (4,610), S040 (5,771), S041 (5,716), S042 (3,425; from report 20), `ALL` (3,562; from report 19) |
| E | Ship Name | NSMV III, NSMV IV, NSMV V, SRIV I, CV3600 Aloha Class-L I (S040), CV3600 Aloha Class-L II (S041 **and** S042), All Ships (S.036-42) |
| F | Level | Yard Total 264, Category 2,085, Group 4,890, Code 26,869 |
| G/H | Category No / Category | text `1` Management, `3` DESIGN TOTAL, `4` Procurement & Material Control, `6` PRODUCTION TOTAL (reports 1–5) / PRODUCTION TOTAL (DIRECT) + PRODUCTION TOTAL (INDIRECT) (reports 6–45), `7` FIXED PRICE LABOR CONTRACTS, `8` Production Management, `9` QUALITY & ACCURACY CONTROL; blank on Yard Total |
| I/J | Group No / Group | text `60`…`69` (upper-case names, e.g. DOCK OUTFITTING), plus `669` "T&M Turnkey Scope" (234 rows), and `74` (3 rows) / `75` (1 row) with blank Group on the 4 derived FIXED PRICE rows |
| K | Code | text, 131 distinct (blank on Yard Total) — 3-digit team codes 150…901, plus group/category codes |
| L | Description | 134 distinct; 58 blank (all code 699, reports 13–22) |
| M | Coordinator | 99 non-blank (12 `(Coordinator)` placeholders + 87 rows naming 11 people) — Category/Code rows |
| N | Class | Direct 16,391 / Indirect 7,315 / Fixed price 4,168; blank on Yard Total and non-production categories |
| O | Class Basis | `Reported` 26,005; `Inferred by code (report not split)` 1,869 (= PRODUCTION TOTAL rows of reports 1–5) |
| P | Budget | int, 19,164 filled (2,924 zero), max 8,059,059 |
| Q | % Comp | int/float 0–100, 4,706 blank |
| R | Overall Actual | int ≥ 0; blank on all 4,168 fixed-price rows |
| S | Overall Progress | int ≥ 0, never blank |
| T | Overall Prod % | float, 13,197 blank |
| U | Period Actual | int, −7,479…54,426, 89 negatives, 4,162 blank |
| V | Period Progress | int, −14,405…569,360, 155 negatives, never blank |
| W | Period Prod % | float, 24,857 blank, range −20,017,299.4…258,266.9 (division by tiny actuals) |
| X | Source | `1.pdf` … (54 distinct source PDFs) |
| Y/Z | Derived / Note | 10 rows `Yes` + "Line missing from ship page; recovered as All Ships minus other ships (matches group/contract total gap)" |
| AD:AI | side table | see §6 |

Level hierarchy (filled columns): Yard Total rows carry only measures and `Description = Yard Total`;
Category rows carry Category No/Category; Group rows add Group No/Group (only inside production);
Code rows carry Code/Description/Class/Class Basis. Code `699` appears twice per (report, ship) in reports
26–27 for all 7 ship values (Direct "T&M Turnkey Scope" + Indirect "Accuracy control") — the only duplicate key.

Roll-up checks (`raw_checks.py`, tolerance 1 h, residuals are PDF rounding):
Group ← Codes: 97–99% exact, rest mostly ≤ 3 h (e.g. Overall Actual 4,698 ok / 141 ≤3 / 51 >3).
Category ← Groups/Codes: 95–99% exact. **Yard Total = Σ categories excluding FIXED PRICE LABOR CONTRACTS
and PRODUCTION TOTAL (INDIRECT)** — 264/264 for all four measures (tol 3 h). Period vs cumulative
(Overall(w) − Overall(w−1)): Progress 25,435 ok / 97 off; Actual 20,750 ok / 1,066 off. Prod %
recomputation (1 dp): Overall 19,537 ok / 1,374 off; Period 6,591 ok / 2,641 off. % Comp decreases week-on-week
378 times; never > 100.

### 4.2 Planned = Period Progress, Actual = Period Actual — confirmed

`pva_vs_raw.py` joins every S-code cell of every block (all 10 sheets) to the Code row with the same
(report week, ship = S-code, code):

| Mapping | Planned matches / mismatches | Actual matches / mismatches |
|---|---|---|
| **By header label** (`Week N` → report N) | **13,797 / 0** | **10,859 / 0** |
| By position (column i → report i) | 13,755 / 42 | 10,816 / 43 |

All 85 positional mismatches are 610/620 positions 42–43. Remaining non-matches are structural:
230 Planned / 206 Actual zero cells with **no PSR row** (621 block positions 1–43, and W44–45 zeros for codes
absent from the PSR: 642 S037, 658, 668, 674, 683, 745 S040–42, 754, 755 S037, 756); 2,932 Actual blanks on
700 where the PSR Period Actual is blank and 6 where it is 0. No sheet value is non-zero where the PSR has no
row. Spec example verified: `610!E9` = 10 (Planned, S037, 612, week 2) = Period Progress 10, `610!E10` = 11
= Period Actual 11.

**Decision: value *i* in a block row is NOT report index *i* on 610/620; use the header label.** On
630…700 label = position = report index (1..45, 46..52 empty future).

PSR codes not on any team sheet: 150–901 non-production; 600–608 and supervisors 610…690 (indirect);
608 Re-Docking (2 rows). Team-sheet codes not in the PSR: 621, 658, 668, 674, 683, 754.

---

## 5. Productivity Report, TEMP Dashboard, Project Cumulative Data

### 5.1 Productivity Report

Only text: `B2 Ⅰ. Weekly Production Output Status`, `W2 Ⅱ. Weekly Productivity Status`; section labels
`B6 •Section Block Assembly`, `B15 •Shop Outfitting`, `B24 •Gland Block Assembly` (sic), `B33 •Shop Painting`;
`W6 Total`, `W15 610`, `W24 620`, `W35 630`, `W44 640`. **No drawing, no charts, no formulas.** The built-in
template must be designed from this skeleton (two columns of chart slots: left 4 output panels, right
Total + one per team), not reproduced from existing charts.

### 5.2 TEMP Dashboard

Cells: `C1 Overall`, `M1 S037`, `W1 S040`, `AG1 S041`, `AQ1 S042`; column A band labels `A3 Cumu`, `A29 610`,
`A75 620`, `A121 630`, `A167 640`, `A213 650`, `A259 660`, `A305 670`, `A351 680`, `A397 690` (46-row bands).
86 charts (chart152–chart237), all copies of team-sheet charts:
* "Overall" column C..M (two charts per row, ~320 px wide): each band holds the team's ALL TABLES weekly +
  cumulative chart (K2/K3) followed by its sub-team charts (K1).
* S-code columns M..BA: only **8** K4 cumulative shaded-gap charts — 610 band (`M29:W42`, `W29:AG42`,
  `AG29:AQ42`, `AQ29:BA42` → S037/S040/S041/S042 from `610 Project Cumulative Data`) and 620 band (`M75…BA88`).
  No S036 column, nothing for 630–690, nothing in the `Cumu` row.
* Defects: the **630 band (`C121:M130`) holds the 640 ALL TABLES charts** (chart175/176), duplicating chart185/186
  in the 640 band; the 640 band stops at 647 (no 648/649 charts); one title is 3 pt (chart177).

### 5.3 `6x0 Project Cumulative Data` (9 sheets)

Header row per S-code block: `A = "S036 - cumulative hours"`, `B..BA = Week 1 … Week 52` (52 regular labels
on every sheet, including 610/620). Two layouts:
* **610** (A1:BA48): rows 1–23 = five 5-row blocks (title, `Planned`, `Actual`, 2 blank); helper rows at
  30–32 (S036), 34–36, 38–40, 42–44, 46–48: `Gap baseline`, `Planned > Actual`, `Actual > Planned`.
* **620…690** (A1:BA34): 7-row blocks at 1, 8, 15, 22, 29: title, `Planned`, `Actual`, `Gap baseline`,
  `Gap: Planned > Actual`, `Gap: Actual > Planned`, blank.

Formulas (`B2`, 610): `=IF(COUNT('610'!D7,'610'!D22,…,'610'!D112)=0,NA(),SUM('610'!$D7:D7,'610'!$D22:D22,…))`
= running total of that S-code's Planned across all sub-team blocks of the sheet, `#N/A` when no block has a
value in that column (positional, so column B..BA = team-sheet D..BC; on 610/620 week 42/43 = reports 44/45).
Helpers: `Gap baseline =IF(AND(ISNUMBER(B2),ISNUMBER(B3)),MIN(B2,B3),NA())`,
`Planned > Actual =…MAX(B2-B3,0)…`, `Actual > Planned =…MAX(B3-B2,0)…` — exactly as §4.2 states.

Cached-value state (`cumulative_sheets.py`): 610/620 — 40 formula cells without cache (columns AQ:AT of the
10 P/A rows), all other cells match a recomputation; 680 — 90 uncached (AS:AZ) and 48 stale helper cells;
630, 640, 650, 660, 670, 690 — **all 520 P/A formula cells uncached** and 267–561 stale helper cells. The app
must compute these series itself.

---

## 6. Report-week calendar (golden `pva-calendar.json`)

Source: side table `'Raw Data (Parsed)'!AD1:AI46` (`Week`, `Report week`, `Report date` (real dates),
`Ships with own page`, `Code rows`, `Recovered (derived) rows`), cross-checked against columns A:C of every
row (0 label/date conflicts). 45 reports, none missing, no ISO week repeated.

* Report 1 = `2552 - 2601` = **2025-W52 + 2026-W01 combined**, Mon 2025-12-22 … Sun 2026-01-04, published Tue 2026-01-06.
* Reports 2…45 = ISO 2026-W02 … **2026-W45** (index = ISO week number), last = Mon 2026-11-02 … Sun 2026-11-08, published **Wed 2026-11-11**.
* Report date weekday: Tue 15, Wed 19, Thu 10, Fri 1 (report 36, 2026-09-11); 2–5 days after the Sunday.
* 2026 has 53 ISO weeks; reports never reach W53 here.

| Idx | Label | ISO week(s) | Mon | Sun | Report date | Day | +days | Ships (long table) |
|---:|---|---|---|---|---|---|---:|---|
| 1 | 2552 - 2601 | 2025-W52 + 2026-W01 | 2025-12-22 | 2026-01-04 | 2026-01-06 | Tue | 2 | S035 S036 S037 S038 S040 S041 |
| 2 | 2602 | 2026-W02 | 2026-01-05 | 2026-01-11 | 2026-01-13 | Tue | 2 | S036 S037 S038 S040 S041 |
| 3 | 2603 | 2026-W03 | 2026-01-12 | 2026-01-18 | 2026-01-20 | Tue | 2 | S036 S037 S038 S040 S041 |
| 4 | 2604 | 2026-W04 | 2026-01-19 | 2026-01-25 | 2026-01-28 | Wed | 3 | S036 S037 S038 S040 S041 |
| 5 | 2605 | 2026-W05 | 2026-01-26 | 2026-02-01 | 2026-02-03 | Tue | 2 | S036 S037 S038 S040 S041 |
| 6 | 2606 | 2026-W06 | 2026-02-02 | 2026-02-08 | 2026-02-10 | Tue | 2 | S036 S037 S038 S040 S041 |
| 7 | 2607 | 2026-W07 | 2026-02-09 | 2026-02-15 | 2026-02-17 | Tue | 2 | S036 S037 S038 S040 S041 |
| 8 | 2608 | 2026-W08 | 2026-02-16 | 2026-02-22 | 2026-02-25 | Wed | 3 | S036 S037 S038 S040 S041 |
| 9 | 2609 | 2026-W09 | 2026-02-23 | 2026-03-01 | 2026-03-03 | Tue | 2 | S036 S037 S038 S040 S041 |
| 10 | 2610 | 2026-W10 | 2026-03-02 | 2026-03-08 | 2026-03-10 | Tue | 2 | S036 S037 S038 S040 S041 |
| 11 | 2611 | 2026-W11 | 2026-03-09 | 2026-03-15 | 2026-03-17 | Tue | 2 | S036 S037 S038 S040 S041 |
| 12 | 2612 | 2026-W12 | 2026-03-16 | 2026-03-22 | 2026-03-25 | Wed | 3 | S036 S037 S038 S040 S041 |
| 13 | 2613 | 2026-W13 | 2026-03-23 | 2026-03-29 | 2026-03-31 | Tue | 2 | S036 S037 S038 S040 S041 |
| 14 | 2614 | 2026-W14 | 2026-03-30 | 2026-04-05 | 2026-04-08 | Wed | 3 | S036 S037 S038 S040 S041 |
| 15 | 2615 | 2026-W15 | 2026-04-06 | 2026-04-12 | 2026-04-15 | Wed | 3 | S036 S037 S038 S040 S041 |
| 16 | 2616 | 2026-W16 | 2026-04-13 | 2026-04-19 | 2026-04-21 | Tue | 2 | S035 S036 S037 S038 S040 S041 |
| 17 | 2617 | 2026-W17 | 2026-04-20 | 2026-04-26 | 2026-04-28 | Tue | 2 | S036 S037 S038 S040 S041 |
| 18 | 2618 | 2026-W18 | 2026-04-27 | 2026-05-03 | 2026-05-05 | Tue | 2 | S036 S037 S038 S040 S041 |
| 19 | 2619 | 2026-W19 | 2026-05-04 | 2026-05-10 | 2026-05-12 | Tue | 2 | ALL S036 S037 S038 S040 S041 |
| 20 | 2620 | 2026-W20 | 2026-05-11 | 2026-05-17 | 2026-05-19 | Tue | 2 | ALL S036 S037 S038 S040 S041 S042 |
| 21 | 2621 | 2026-W21 | 2026-05-18 | 2026-05-24 | 2026-05-27 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 22 | 2622 | 2026-W22 | 2026-05-25 | 2026-05-31 | 2026-06-03 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 23 | 2623 | 2026-W23 | 2026-06-01 | 2026-06-07 | 2026-06-11 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 24 | 2624 | 2026-W24 | 2026-06-08 | 2026-06-14 | 2026-06-17 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 25 | 2625 | 2026-W25 | 2026-06-15 | 2026-06-21 | 2026-06-25 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 26 | 2626 | 2026-W26 | 2026-06-22 | 2026-06-28 | 2026-07-01 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 27 | 2627 | 2026-W27 | 2026-06-29 | 2026-07-05 | 2026-07-09 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 28 | 2628 | 2026-W28 | 2026-07-06 | 2026-07-12 | 2026-07-15 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 29 | 2629 | 2026-W29 | 2026-07-13 | 2026-07-19 | 2026-07-23 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 30 | 2630 | 2026-W30 | 2026-07-20 | 2026-07-26 | 2026-07-30 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 31 | 2631 | 2026-W31 | 2026-07-27 | 2026-08-02 | 2026-08-06 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 32 | 2632 | 2026-W32 | 2026-08-03 | 2026-08-09 | 2026-08-13 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 33 | 2633 | 2026-W33 | 2026-08-10 | 2026-08-16 | 2026-08-19 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 34 | 2634 | 2026-W34 | 2026-08-17 | 2026-08-23 | 2026-08-26 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 35 | 2635 | 2026-W35 | 2026-08-24 | 2026-08-30 | 2026-09-02 | Wed | 3 | ALL S036 S037 S038 S040 S041 S042 |
| 36 | 2636 | 2026-W36 | 2026-08-31 | 2026-09-06 | 2026-09-11 | Fri | 5 | ALL S036 S037 S038 S040 S041 S042 |
| 37 | 2637 | 2026-W37 | 2026-09-07 | 2026-09-13 | 2026-09-17 | Thu | 4 | ALL S036 S037 S038 S040 S041 S042 |
| 38 | 2638 | 2026-W38 | 2026-09-14 | 2026-09-20 | 2026-09-23 | Wed | 3 | ALL S037 S040 S041 S042 |
| 39 | 2639 | 2026-W39 | 2026-09-21 | 2026-09-27 | 2026-09-30 | Wed | 3 | ALL S037 S040 S041 S042 |
| 40 | 2640 | 2026-W40 | 2026-09-28 | 2026-10-04 | 2026-10-07 | Wed | 3 | ALL S037 S040 S041 S042 |
| 41 | 2641 | 2026-W41 | 2026-10-05 | 2026-10-11 | 2026-10-15 | Thu | 4 | ALL S037 S040 S041 S042 |
| 42 | 2642 | 2026-W42 | 2026-10-12 | 2026-10-18 | 2026-10-21 | Wed | 3 | ALL S037 S040 S041 S042 |
| 43 | 2643 | 2026-W43 | 2026-10-19 | 2026-10-25 | 2026-10-29 | Thu | 4 | ALL S037 S040 S041 S042 |
| 44 | 2644 | 2026-W44 | 2026-10-26 | 2026-11-01 | 2026-11-04 | Wed | 3 | ALL S037 S040 S041 S042 |
| 45 | 2645 | 2026-W45 | 2026-11-02 | 2026-11-08 | 2026-11-11 | Wed | 3 | ALL S037 S040 S041 S042 |

---

## 7. Team codes, names, classes and name drift

Union of `Raw Data (Parsed)` Code rows, team-sheet block titles and Review names (golden
`pva-raw-checks.json → teams`). Team-sheet titles differ from PSR descriptions for 45 codes (abbreviations,
typos such as "Boundry", "CCOT/WBT", "Accomodations"). Codes 711–**756** exist (spec says 711–752).

| Code | Team-sheet title (cell) | Raw Data description(s) | Raw class (basis) | Raw category |
|---|---|---|---|---|
| 150 | — | Project Management | None (None) | Management |
| 300 | — | Engineering General/Management | None (None) | DESIGN TOTAL |
| 310 | — | Project Engineering | None (None) | DESIGN TOTAL |
| 330 | — | Hull Design | None (None) | DESIGN TOTAL |
| 350 | — | Piping Design | None (None) | DESIGN TOTAL |
| 360 | — | Electrical Design | None (None) | DESIGN TOTAL |
| 370 | — | Outfitting Design | None (None) | DESIGN TOTAL |
| 410 | — | Procurement | None (None) | Procurement & Material Control |
| 420 | — | Material Control | None (None) | Procurement & Material Control |
| 600 | — | Production General | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 601 | — | Plate Priming | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 602 | — | Ship Services | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 603 | — | PSI Turnkey Support | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 604 | — | HSE Team | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 605 | — | Fire Watch | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 607 | — | DCN's & RW | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 608 | — | Re-Docking Team | Direct (Inferred by code (report not split)) | PRODUCTION TOTAL |
| 610 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 612 | 612 - General Services (610!B6) | Deck Machinery; General Services; Tank Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 613 | 613 - Deckhouse Outfitting (610!B21) | Deckhouse Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 614 | 614 - Accommodation Electrical (610!B36) | Deck Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 615 | 615 - Electrical Outfitting (610!B51) | Electrical; Electrical Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 616 | 616 - E/R & Machinery Outfitting (610!B66) | E/R & Machinery Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 617 | 617 - Accommodations Outfitting Testing (610!B81) | Accomodations Outfitting Testing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 618 | 618 - E/R & Machinery Final Outfitting (610!B96) | E/R & Machinery Final Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 619 | 619 - Outfitting Testing (610!B111) | Outfitting Testing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 620 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 621 | 621 - Final Outfitting Machinery (620!B4) | — | — |  |
| 623 | 623 - Deck Machinery (620!B19) | Deck Machinery | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 624 | 624 - E/R Machinery Spaces (620!B34) | E/R & Machinery Spaces | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 630 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 631 | 631 - General MFG Jigs (630!B4) | General MFG Jigs | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 632 | 632 - Large Panel Line - A (630!B19) | Large Panel Line - A | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 633 | 633 - Double Bottom Line - B (630!B34) | Double Bottom Line - B | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 634 | 634 - Plate & Profile Cutting (630!B49) | Plate & Profile Cutting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 635 | 635 - Web Line - C (630!B64) | Web Line - C | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 637 | 637 - Bulkhead Line - D (630!B79) | Bulkhead Line - D | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 638 | 638 - Curved Panel Prefab, Bending (630!B94) | Curved Panel Prefab, Bending | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 639 | 639 - Curved Panel Line - F (630!B109) | Curved Panel Line - F | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 640 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 641 | 641 - Section Assembly 1 - G0 (640!B4) | Section Assembly Fitting - G0; Section Assembly I - G0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 642 | 642 - GB Assembly 3 - I0 (640!B19) | Grand Block Assembly III - I0; Section Assembly Shipfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 643 | 643 - Section Welding 3 - G0 (640!B34) | Section Assembly Welding - G0; Section Assembly Welding I - G0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 644 | 644 - GB Assembly 1 - H0 (640!B49) | Grand Block Assembly I - H0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 645 | 645 - GBAssembly 2 - H0 (640!B64) | Grand Block Assembly II - H0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 646 | 646 - GB Welding 1 - H0 (640!B79) | Grand Block Welding I - H0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 647 | 647 - GB Welding 2 - H0 (640!B94) | Grand Block Welding II - H0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 648 | 648 - GB Welding 3 - I0 (640!B109) | Grand Block Welding III - I0 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 649 | 649 - Boundry Testing & Outfitting (640!B124) | Boundary Testing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 650 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 651 | 651 - Structural Outfitting (650!B4) | Structural Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 652 | 652 - Hull Erection Welding 1 (650!B19) | Hull Erection Welding 1 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 653 | 653 - Hull Erection 2 (650!B34) | Hull Erection 2 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 654 | 654 -  Hull Erection Welding 2 (650!B49) | Hull Erection Welding 2 | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 655 | 655 - DCN's & RW (650!B64) | Repair / Rework Team | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 656 | 656 - Tank Testing (650!B79) | Tank Testing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 657 | 657 - Hull Erection Welding (650!B94) | Hull Erection Welding | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 658 | 658 - Hull Erection 2nd Shift (650!B109) | — | — |  |
| 659 | 659 - Hull Erection Fitting (650!B124) | Hull Erection Fitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 660 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 661 | 661 - Section Outfitting DBL, BHD (660!B4) | Section Outfitting DBL, BHD | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 662 | 662 - Section Assembly Outfitting (660!B19) | Section Assembly Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 663 | 663 - GB Outfitting (660!B34) | GB Outfitting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 664 | 664 - GB Outfitting - Deckhouse (660!B49) | GB Outfitting - Deckhouse | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 665 | 665 - Outfitting & Testing (660!B64) | Outfitting Testing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 667 | 667 - Section & GB Outfitting (660!B79) | Section & Grand Block Testing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 668 | 668 - Outfitting Supervisor 2 (660!B94) | — | — |  |
| 669 | 669 - T&M Turnkey Work (660!B109) | T&M Turnkey Scope; T&M Turnkey Work | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 670 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 671 | 671 - Paint Hall (670!B4) | Paint Hall | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 672 | 672 - ER, Aft Tank Painting (670!B19) | ER, Aft Tank Painting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 673 | 673 - MD, DH, Shell Painting (670!B34) | MD, DH, Shell Painting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 674 | 674 - T&C Electrical (670!B49) | — | — |  |
| 676 | 676 - Ship Services (670!B64) | Ship Services | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 677 | 677 - PSPC Grinding (670!B79) | PSPC Grinding | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 678 | 678 - WBT P Painting (670!B94) | WBT P Painting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 679 | 679 - WBT S Painting (670!B109) | WBT S Painting | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 680 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 681 | 681 - Deck/Cargo Equipment T&C (680!B4) | Deck / Cargo Equipment | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 682 | 682 - Machinery Space Equipment T&C (680!B19) | Machinery Space Equipment | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 683 | 683 - Electrical T&C (680!B34) | — | — |  |
| 690 | — | Supervisors | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 692 | 692 - CCOT/WBT Cleaning (690!B3) | COT/WBT Cleaning | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 693 | 693 - Logistics & Transportation (690!B17) | Logistics & Transportation 1 | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 696 | 696 - Safety Railing (690!B32) | Safety Railing | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 697 | 697 - Rigging & Transportation (690!B47) | Rigging & Transportation | Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (INDIRECT) |
| 698 | 698 - Scaffolding 2 (690!B62) | Scaffolding II | Direct (Inferred by code (report not split)); Direct (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT) |
| 699 | 699 - Production Operations (690!B77) | Accuracy control; None; T&M Turnkey Scope | Direct (Reported); Indirect (Inferred by code (report not split)); Indirect (Reported) | PRODUCTION TOTAL; PRODUCTION TOTAL (DIRECT); PRODUCTION TOTAL (INDIRECT) |
| 711 | 711 - HVAC TKEY (700!B4) | HVAC TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 712 | 712 - Insulation TKEY (700!B18) | Insulation TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 713 | 713 - Electrical TKEY (700!B32) | Electrical TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 714 | 714 - Fiber Optics TKEY (700!B46) | Fiber Optics Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 715 | 715 - DH Structural TKEY (700!B60) | I0 DH Structural TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 716 | 716 - Joinery TKEY (700!B74) | Accommodation Joinery Contract; Public Spaces Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 717 | 717 - Paint TKEY (700!B88) | Paint TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 718 | 718 - Dock Structural TKEY (700!B102) | Dock Structural TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 719 | 719 - Reefer Plant TKEY (700!B116) | Joinery Hot Work Contract; Reefer Plant Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 741 | 741 - Cabin Area TKEY (700!B130) | Cabin Area TK Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 742 | 742 - Galley TKEY (700!B144) | Galley Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 743 | 743 - Accomodations TKEY (700!B158) | Accommodation Piping Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 744 | 744 - Elevator TKEY (700!B172) | Elevator Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 745 | 745 - Hi-Fog TKEY (700!B186) | Hi-Fog Contract; LNG Piping | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 746 | 746 - Loose F&S TKEY (700!B200) | Loose F&S Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 747 | 747 - Inergen System TKEY (700!B214) | Inergen System Contract; Novec Firefighting Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 748 | 748 - Propulsion TKEY (700!B228) | Propulsion Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 749 | 749 - Diesel Generators TKEY (700!B242) | Diesel Generators & Lifeboats Contrac; Diesel Generators & Lifeboats Contract; Diesel Generators Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 751 | 751 - Multi-Core TKEY (700!B256) | Multi-Core Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 752 | 752 - Galley Firefighting TKEY (700!B270) | Galley Firefighting Contract | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 753 | 753 - Outside Paint TKEY (700!B284) | Outside Paint TK | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 754 | 754 T&C Marine Engineer (700!B298) | — | — |  |
| 755 | 755 - LNG Piping TKEY (700!B312) | LNG Piping | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 756 | 756 - Piping Penetration Sealing and Testing (700!B326) | Piping Penetration Sealing and Testing | Fixed price (Reported) | FIXED PRICE LABOR CONTRACTS |
| 800 | — | Production Management | None (None) | Production Management |
| 820 | — | Production Planning | None (None) | Production Management |
| 830 | — | Construction Management | None (None) | Production Management |
| 840 | — | Production Automation | None (None) | Production Management |
| 850 | — | Production Budgeting | None (None) | Production Management |
| 860 | — | Production Engineering | None (None) | Production Management |
| 900 | — | Quality Control | None (None) | QUALITY & ACCURACY CONTROL |
| 901 | — | Accuracy Control | None (None) | QUALITY & ACCURACY CONTROL |

Name drift inside the PSR (same code, different description; `name_drift_raw`):

| Code | Descriptions (ships, report weeks) |
|---|---|
| 612 | General Services (S035–S041, 1–45); **Deck Machinery** (ALL, S040–S042, 3–45); Tank Outfitting (S040, 21–45) |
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

Class: every 6xx production code is Direct or Indirect (`Inferred by code` in reports 1–5, `Reported` after);
indirect = 600–607, the nine supervisor codes 610…690, 693, 697, 699 (Accuracy control); 608 Re-Docking is
Direct; 7xx are `Fixed price`; 1xx–4xx, 8xx, 9xx have no class.

---

## 8. Chart inventory (golden `pva-chart-inventory.csv`, `pva-charts.json`, `pva-chart-patterns.json`)

237 chart parts, all anchored (no orphans), 0 pie/scatter/area charts; `dispBlanksAs="gap"` everywhere.

| Sheet | K1 | K1/700 | K2 | K2/700 | K3 | K3/700 | K4 | Total | Parts |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 610 | 8 |  | 1 |  | 1 |  | 5 | 15 | chart1–chart15 |
| 620 | 3 |  | 1 |  | 1 |  | 5 | 10 | chart16–chart25 |
| 630 | 8 |  | 1 |  | 1 |  | 5 | 15 | chart26–chart40 |
| 640 | 9 |  | 1 |  | 1 |  | 5 | 16 | chart41–chart56 |
| 650 | 9 |  | 1 |  | 1 |  | 5 | 16 | chart57–chart72 |
| 660 | 8 |  | 1 |  | 1 |  | 5 | 15 | chart73–chart87 |
| 670 | 8 |  | 1 |  | 1 |  | 5 | 15 | chart88–chart102 |
| 680 | 3 |  | 1 |  | 1 |  | 5 | 10 | chart103–chart112 |
| 690 | 6 |  | 1 |  | 1 |  | 5 | 13 | chart113–chart125 |
| 700 |  | 24 |  | 1 |  | 1 |  | 26 | chart126–chart151 |
| TEMP Dashboard | 60 |  | 9 |  | 9 |  | 8 | 86 | chart152–chart237 |

Every team sheet 610…690 has **N + 7 charts**: N K1 sub-team charts, one K2, one K3 and five K4 (one per
S-code, including S036). Sheet 700 has 24 K1 and one K2/K3, all Planned-only. Ref validation: every K1
chart references its own block's Total rows and header row; every K2/K3 its ALL TABLES rows; only issue =
TEMP Dashboard chart175/176 (§5.2).

### 8.1 K1 — sub-team weekly Planned vs Actual (122 charts; 62 on team sheets)

* Anchor: oneCellAnchor at `BD43, BD58, …` (610/620, step 15 rows) or `BF44, BF59, …` (630+), size
  718 × 257 px (6,840,000 × 2,448,000 EMU); TEMP copies ≈ 318–321 × 140–240 px.
* Title (rich text, 9 pt bold): `"<block title> – Planned vs Actual  (shaded gap: orange = actual > plan, green = actual < plan)"`.
* `lineChart`, grouping standard, `varyColors=1`, markers on, `c:style 2`, roundedCorners 1.
  * Series 0 `Planned (earned hrs)` (literal name): cat = block header row (`'610'!$D$6:$BA$6`), val = Total
    Planned row; line `#1F4E79` 22,000 EMU (1.73 pt) solid, marker circle size 4 fill/line `#1F4E79`.
  * Series 1 `Actual (hrs worked)`: val = Total Actual row; line `#C00000` 1.73 pt, marker diamond size 5 `#C00000`.
  * **upDownBars** gapWidth 60: up `#F4B183` (Actual > Planned), down `#A9D18E` (Actual < Planned).
* Category axis (bottom): numFmt General, no tick marks, labels rotated −45° (`rot=-2700000`), 7 pt,
  `tickLblSkip=3`, crosses autoZero. Value axis (left): `#,##0`, major gridlines `#D9D9D9` 0.5 pt, title
  `Hours per week` (8 pt, overlay), 8 pt labels. Legend bottom, manual layout x 0.2 y 0.91 w 0.6 h 0.07, 8 pt.
  Plot manual layout x 0.10 y 0.14 w 0.87 h 0.56. No data labels.
* 700 variant (24): single Planned series, no up/down bars, 1,040 × 400 px at `BR<hr>`.

### 8.2 K2 / K3 — ALL TABLES weekly / cumulative (18 + 2)

Same styling as K1, size 831 × 287 px at `BD12`/`BD28` (610/620) or `BF12`/`BF28` (630+); cat = ALL TABLES
header row, val = Total Planned/Actual (K2) or Cumulative Planned/Actual (K3). K2: tickLblSkip 2, markers as K1,
up/down gap 60. K3: **no markers** (`symbol none`), up/down **gapWidth 0** (continuous band), value-axis title
`Hours (cumulative)`. Titles `"<team> – all tables, weekly Planned vs Actual  (shaded gap: …)"` /
`"<team> – all tables, cumulative  (shaded gap: …)"`. 700 versions: Planned only, no bars (weekly series has no name).

### 8.3 K4 — S-code cumulative shaded gap (53: 45 on team sheets, 8 on TEMP)

* twoCellAnchor (exact): 610 `BP12:CC26, BP27:CC42, BP43:CC58, BP59:CC74, BP75:CC90`; 620 `BP11:CC27 …`;
  630–690 `BS12:CE28 …` (650: `BT…CF`). Has chart style/colour parts (`style#.xml`, `colors#.xml`).
* Title `"S036 - Cumulative Planned vs Actual"` 14 pt (13.2 pt on 9), chart area fill `bg1`, border
  `tx1 lumMod 15000 lumOff 85000` 0.75 pt, plot area no fill. Legend bottom 11 pt.
* Group 1 `barChart` col **stacked**, gapWidth 70, overlap 100: idx2 `Gap baseline` (noFill), idx3
  `Gap: Planned > Actual` solid `#70AD47`, idx4 `Gap: Actual > Planned` solid `#E53935`; val = helper rows,
  cat = `'6x0 Project Cumulative Data'!$B$1:$BA$1`.
* Group 2 `lineChart`: idx0 `Planned (earned hrs)` `#4472C4` 2.25 pt, circle 5 (accent1); idx1
  `Actual (hrs worked)` `#ED7D31` 2.25 pt, circle 5 (accent2); val = cumulative rows.
* Axes share the primary pair (no secondary axis). Cat axis: labels rotated +45°, 11 pt (6 pt on TEMP),
  tickLblSkip 2, `sourceLinked=1`. Val axis `#,##0`, gridlines `tx1 15%`, title `Cumulative hours`, no line.
* **Series names are missing** (no `c:tx`) on all 35 K4 charts of sheets 630–690 → Excel shows "Series1…5" in
  the legend; 610/620 and TEMP copies have names.

Implications for the engine's built-in templates: K1/K2 = line pair with "difference band" rendered as bars
per category (gap 60) — the native shaded-gap chart with crossover interpolation supersedes it; K3 = same
with gap 0 (continuous band, colours orange/green); K4 = cumulative lines with green/red band (`#70AD47`
where Planned leads, `#E53935` where Actual leads). Colour semantics are consistent: warm = Actual above plan.

---

## 9. Corrections to the spec (§4.1, §4.2, §8.2)

1. §4.2 "values are positional: value *i* belongs to report week *i*" — **wrong for 610/620**: the header label
   is the report week; positions 42/43 hold reports 44/45; reports 42/43 are missing there. On 630…700 label =
   position. "The ALL TABLES block skips different numbers" — correct (44, 45), but its labels are the wrong ones.
2. §4.2 "blocks start at different rows (e.g. 690!B3, 610!B6)" — correct; also 4 on all other sheets; block
   spacing 15 rows (14 on 700 and between 690's first two blocks).
3. §4.2 Week columns: 52 on 630…700 (D..BC) but only **50 on 610/620** (D..BA).
4. §4.2 Sheet 700 "malformed block 747 with duplicated, misaligned S-code rows" — **not present** in this file;
   747 is well-formed (rows 214–226). The 700 oddities are: no Actuals, Planned-only charts, `n/a` dashboard.
5. §4.2 "Report Date: Tuesday after the week" — Tue/Wed/Thu/Fri (15/19/10/1); report-date text column C has
   135 blanks (report 40); the side table carries real dates.
6. §4.2 Category list — Category 6 has three spellings over time: `PRODUCTION TOTAL` (reports 1–5, class
   inferred) then `PRODUCTION TOTAL (DIRECT)` / `(INDIRECT)`; group `669 T&M Turnkey Scope` and derived group
   numbers 74/75 exist; Group names are upper-case.
7. §4.2 `610-690 Review` — headline values all correct, but: "52 week slots" are **column positions**, not
   weeks; "Recent (W40–43)" = fixed columns AQ:AT; 7.52%, active pairs, negatives, ratings are hard-coded from a
   W1–43 snapshot; the active-pair, sheet-0-Planned, active-team and status values cannot be recomputed from the
   current team-sheet cells alone (need W1–43 cut-off + Raw Data back-fill for 610/620 W42–43).
8. §4.2 helper rows are "stacked as areas" — they are **stacked columns** (gap 70, overlap 100) in a bar+line
   combo; the per-block "shaded gap" is up/down bars on a line chart.
9. §4.2 Productivity Report "Section II (Total, 610, 620, 630, 640 …)" — labels stop at 640 and there are no
   charts at all. TEMP Dashboard "columns Overall / S037 / S040 / S041 / S042, rows Cumulative / 610 … 690" — the
   S-code columns are populated only for 610 and 620; `Cumu` row is empty; the 630 row shows 640 charts.
10. §4.1 team list — 711 to **756** (753 Outside Paint, 754 T&C Marine Engineer, 755 LNG Piping, 756 Piping
    Penetration Sealing and Testing); "Some codes carry two descriptions (641, 642, 716, 719, 747, 749)" — also
    612 (three), 615, 643, 669, 699 (three incl. blank), 745.
11. §8.2 "Pair = one S-code × week slot with both values present" — the Review's "nonzero pair" is Planned ≠ 0
    OR Actual ≠ 0. PVA-12 "last 4 reported weeks" ≠ the workbook's fixed W40–43 (0.8767 vs 1.0046).
    PVA-11 order and thresholds agree with the workbook (workbook wins in any case).
12. §6 `fact_weekly` keyed by ISO week: correct only via the label/report-index mapping; position-based keys would
    put 610/620 W44–45 hours into W42–43.

## 10. Additional checks the data supports

* **Report weeks missing from a team sheet** (610/620: reports 42, 43 present in PSR, absent on sheet) — High.
* **Label/position disagreement per block** (13 blocks) and **ALL TABLES label set ≠ sub-block label set** (610, 620).
* **Sheet vs PSR reconciliation** (X-check): every sheet cell vs Code-row Period Progress/Actual — currently
  0 mismatches by label; flag zero cells with no PSR row (436) and codes absent from the PSR (6).
* **Hard-coded totals** where a formula is expected (block totals AS/AT, AU/AV, 621) — Info.
* **Formula cells without cached values / stale cached values** on cumulative sheets — parse report warning.
* **Dashboard KPI errors** (`#VALUE!` cells) and **dashboard label vs data drift** ("Latest week" = Week 43 vs report 45).
* **Chart reference audit**: chart title code vs referenced block; charts placed in the wrong dashboard band;
  series without names (35); chart category labels from trapped headers.
* **Yard Total identity** (= categories except fixed price & indirect production), **Group ← Code** and
  **Category ← Group** roll-ups with a rounding tolerance of 3 h.
* **PSR period vs cumulative** (1,066 Actual and 97 Progress breaks > 1 h) and **% Comp decreasing** (378).
* **Derived/recovered rows** (10) and their comment cells — Info with source note.
* **Ship coverage**: S035 only in reports 1 and 16; S036/S038 stop at report 37; S042 starts at report 20; `ALL`
  from report 19 — feeds PVA-16 (early stop) with exact report weeks.
* **Code key duplicates** (699 twice per report/ship in reports 26–27, different class).
* **Zero-filled vs blank** inconsistency (621 zero-filled with no PSR rows; 658/668/674/683 zeros only in W44–45).
* **Spike detection** generalised beyond W14/W36: slot 14 holds 447,518 Planned (21.7% of all) and slot 36 226,048
  (11.0%); weekly totals are in `pva-review.json → weekly_totals`.

### Weekly totals (Review A108:E151, slots 1–45; slots 44–45 exist only on 630–690)

| Slot | Planned | Worked | P/W |
|---:|---:|---:|---:|
| 1 | 24,816 | 36,408 | 0.6816 |
| 2 | 20,443 | 30,845 | 0.6628 |
| 3 | 21,985 | 30,974 | 0.7098 |
| 4 | 21,076 | 27,775 | 0.7588 |
| 5 | 12,971 | 17,948 | 0.7227 |
| 6 | 16,716 | 23,761 | 0.7035 |
| 7 | 18,187 | 25,959 | 0.7006 |
| 8 | 12,702 | 19,572 | 0.6490 |
| 9 | 22,108 | 34,486 | 0.6411 |
| 10 | 24,245 | 30,591 | 0.7926 |
| 11 | 25,565 | 36,534 | 0.6998 |
| 12 | 23,614 | 33,468 | 0.7056 |
| 13 | 27,358 | 37,079 | 0.7378 |
| 14 | 447,518 | 29,935 | 14.9497 |
| 15 | 24,949 | 33,342 | 0.7483 |
| 16 | 26,942 | 28,861 | 0.9335 |
| 17 | 25,882 | 35,485 | 0.7294 |
| 18 | 37,039 | 42,965 | 0.8621 |
| 19 | 31,476 | 38,861 | 0.8100 |
| 20 | 40,675 | 37,372 | 1.0884 |
| 21 | 35,867 | 42,921 | 0.8357 |
| 22 | 31,819 | 37,269 | 0.8538 |
| 23 | 36,476 | 43,869 | 0.8315 |
| 24 | 23,012 | 43,079 | 0.5342 |
| 25 | 32,515 | 49,396 | 0.6583 |
| 26 | 43,173 | 44,481 | 0.9706 |
| 27 | 29,810 | 32,092 | 0.9289 |
| 28 | 31,126 | 38,212 | 0.8146 |
| 29 | 32,573 | 43,664 | 0.7460 |
| 30 | 43,430 | 48,779 | 0.8903 |
| 31 | 42,188 | 45,731 | 0.9225 |
| 32 | 56,504 | 48,070 | 1.1755 |
| 33 | 49,808 | 43,288 | 1.1506 |
| 34 | 46,464 | 46,613 | 0.9968 |
| 35 | 40,210 | 43,225 | 0.9302 |
| 36 | 226,048 | 34,481 | 6.5557 |
| 37 | 33,660 | 35,327 | 0.9528 |
| 38 | 43,157 | 40,925 | 1.0545 |
| 39 | 45,842 | 45,509 | 1.0073 |
| 40 | 41,924 | 46,317 | 0.9052 |
| 41 | 38,402 | 45,511 | 0.8438 |
| 42 | 48,674 | 45,842 | 1.0618 |
| 43 | 31,898 | 45,865 | 0.6955 |
| 44 | 37,166 | 26,243 | 1.4162 |
| 45 | 34,577 | 33,662 | 1.0272 |
