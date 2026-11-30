# Research B – P6 query exports (Query2/Query3, P6_Data/P6_History)

Phase 0, read-only research. Sources:

| Key | File / sheet | Data rows |
|---|---|---|
| **Query2** | `Rebalancing Dataset Queries.xlsx` › `Query2` (assignments, "Query A") | 18,528 (rows 2–18,529) |
| **Query3** | `Rebalancing Dataset Queries.xlsx` › `Query3` (weekly history, "Query B") | 26,823 (rows 2–26,824) |
| **P6_Data** | `Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx` › `P6_Data` | 18,560 (rows 2–18,561) |
| **P6_History** | same workbook › `P6_History` | 27,495 (rows 2–27,496) |
| P6_Queries | same workbook › `P6_Queries` (documentation) | – |

Reproduce everything with (from the repo root; nothing is written except the golden file):

```
python3 -I tools/research/B/analyze.py          # -> docs/research/golden/p6-profile.json (~12 s)
python3 -I tools/research/B/xml_cell_types.py   # raw OOXML cell-type census (stdout)
```

`RB_CACHE=<scratch>/rb.pkl` optionally caches the parsed sheets (keep it outside the repo – it holds data).
All numbers below come from those scripts; the JSON holds every count quoted here plus full column profiles.
Dates are Excel serials (1900 system, epoch 1899-12-30). **Data date = 46341 = Sun 15 Nov 2026 00:00**; plan
start = 46342 = Mon 16 Nov 2026.

Primary dataset for check expectations = **P6_Data / P6_History** (the "live workbook" pull the Rebalancing
model computes from). Query2/Query3 figures are given where they differ.

---

## 1. P6_Queries – authoritative SQL and field documentation (transcribed)

The sheet is documentation, transcribed verbatim below. **Cross-check:** the Power Query M code embedded in both
workbooks (`customXml/item1.xml` → DataMashup → `Formulas/Section1.m`) contains exactly this SQL for `Query2` and
`Query3`, plus an unused discovery query `Query1` (`INFORMATION_SCHEMA.COLUMNS` for TRSRCFIN, FINDATES, TASKRSRC).
Connection: `Sql.Database("p6-pmdb", "PMDB", [Query = …])`.

### 1.1 Rebuild instructions (B3–C7)
1. Delete the old table on the P6 sheet (select all cells of the table > Delete), keeping the sheet and its name.
2. Data > Get Data > From Other Sources > Blank Query > Advanced Editor. Delete what is there.
3. Copy the query text from column B below (all its lines) and paste it in. Click Done, then Close & Load To… > Table > Existing worksheet > cell A1 of P6_Data (Query A) or P6_History (Query B).
4. Check that the first header is in cell A1 and the columns are in the order listed in the field tables below. Every formula reads these two sheets by column position.

### 1.2 Query A (loads to P6_Data) – fields

| Column – header | P6 source (table.field) | Meaning / use |
|---|---|---|
| A – Project | PROJECT.proj_short_name | Hull (S.040, S.041, S.042) |
| B – task_id | TASK.task_id | P6 internal activity key |
| C – taskrsrc_id | TASKRSRC.taskrsrc_id | P6 internal assignment key |
| D – Activity ID | TASK.task_code | |
| E – Activity Name | TASK.task_name | |
| F – Status | TASK.status_code | Not Started / In Progress / Completed |
| G – Activity Type | TASK.task_type | |
| H – WBS | CS_Extensions.dbo._WBS_Code(wbs_id) | Full WBS path |
| I – Team | ACTVCODE.short_name (activity code type 1571) | The 600s code. First two digits = trade family. The model uses codes starting with 6 and ignores the rest. |
| J – Department | ACTVCODE.short_name (type 147) | Four-digit group above Team |
| K – Location | ACTVCODE.short_name (type 1599) | |
| L – Resource ID | RSRC.rsrc_short_name | |
| M – Role | ROLES.role_short_name | |
| N – Budget Hrs | TASKRSRC.target_qty | Budgeted units of the assignment |
| O – Actual Hrs | TASKRSRC.act_reg_qty + act_ot_qty | Actual hours – fixed, never rebalanced |
| P – Remaining Hrs | TASKRSRC.remain_qty | The hours that are rebalanced |
| Q – Planned Start | TASKRSRC.target_start_date | |
| R – Planned Finish | TASKRSRC.target_end_date | |
| S – Actual Start | TASKRSRC.act_start_date | |
| T – Actual Finish | TASKRSRC.act_end_date | |
| U – Remaining Start | TASKRSRC.restart_date | Start of the remaining work – used to place hours in quarters |
| V – Remaining Finish | TASKRSRC.reend_date | Finish of the remaining work |
| W – Early Start | TASK.early_start_date | |
| X – Early Finish | TASK.early_end_date | |
| Y – Late Finish | TASK.late_end_date | |
| Z – Total Float Hrs | TASK.total_float_hr_cnt | |
| AA – Calendar Hrs/Week | CALENDAR.week_hr_cnt | |
| AB – Data Date | PROJECT.last_recalc_date | P6 data date of the project |

### 1.3 Query B (loads to P6_History) – fields

| Column – header | P6 source (table.field) | Meaning / use |
|---|---|---|
| A – Project | PROJECT.proj_short_name | Every project with period actuals in the last 3 years |
| B – Project Group | (calculated) | In Scope / Other Project |
| C – Period Name | FINDATES.fin_dates_name | Financial period |
| D – Period Start | FINDATES.start_date | Week used for the capacity history |
| E – Period End | FINDATES.end_date | |
| F – Team | ACTVCODE.short_name (type 1571) | Team code (the model uses codes starting with 6) |
| G – Actual Hrs | SUM(TRSRCFIN.act_qty) | Past-period actual hours |
| H – Activities Worked | COUNT(DISTINCT task_id) | |

### 1.4 Notes (B51–B55)
- *Capacity fields in P6 (documented, not used)*: "RSRCRATE.max_qty_per_hr × CALENDAR.week_hr_cnt is where P6 stores resource capacity. On 18-Nov-2026 it was 0 for almost every 600s resource, with no update history, so it cannot be used."
- "ROLELIMIT.max_qty_per_hr (role limits) is empty. Capacity is therefore measured from past-period actuals (TRSRCFIN), which reconcile to P6 actual hours within 3%."
- "The workbook also carries an unused discovery query named Query1 (connection only). It is harmless and can be deleted in Data > Queries & Connections."

### 1.5 Query A SQL (B58–B111)
```
let
    Source = Sql.Database("p6-pmdb", "PMDB", [Query = "
SELECT  P.proj_short_name                       AS [Project],
        T.task_id,
        TR.taskrsrc_id,
        T.task_code                             AS [Activity ID],
        T.task_name                             AS [Activity Name],
        CASE T.status_code WHEN 'TK_NotStart' THEN 'Not Started'
                           WHEN 'TK_Active'   THEN 'In Progress'
                           WHEN 'TK_Complete' THEN 'Completed' END AS [Status],
        T.task_type                             AS [Activity Type],
        CS_Extensions.dbo._WBS_Code(T.wbs_id, '.') AS [WBS],
        TM.short_name                           AS [Team],
        DP.short_name                           AS [Department],
        LC.short_name                           AS [Location],
        R.rsrc_short_name                       AS [Resource ID],
        RL.role_short_name                      AS [Role],
        TR.target_qty                           AS [Budget Hrs],
        ISNULL(TR.act_reg_qty,0) + ISNULL(TR.act_ot_qty,0) AS [Actual Hrs],
        TR.remain_qty                           AS [Remaining Hrs],
        TR.target_start_date                    AS [Planned Start],
        TR.target_end_date                      AS [Planned Finish],
        TR.act_start_date                       AS [Actual Start],
        TR.act_end_date                         AS [Actual Finish],
        TR.restart_date                         AS [Remaining Start],
        TR.reend_date                           AS [Remaining Finish],
        T.early_start_date                      AS [Early Start],
        T.early_end_date                        AS [Early Finish],
        T.late_end_date                         AS [Late Finish],
        T.total_float_hr_cnt                    AS [Total Float Hrs],
        C.week_hr_cnt                           AS [Calendar Hrs/Week],
        P.last_recalc_date                      AS [Data Date]
FROM    PMDB.dbo.TASKRSRC TR WITH (NOLOCK)
        JOIN PMDB.dbo.TASK    T WITH (NOLOCK) ON T.task_id = TR.task_id AND T.delete_session_id IS NULL
        JOIN PMDB.dbo.PROJECT P WITH (NOLOCK) ON P.proj_id = TR.proj_id
        LEFT JOIN PMDB.dbo.TASKACTV TA_T WITH (NOLOCK)
               ON TA_T.task_id = T.task_id AND TA_T.delete_session_id IS NULL AND TA_T.actv_code_type_id = 1571
        LEFT JOIN PMDB.dbo.ACTVCODE TM WITH (NOLOCK) ON TM.actv_code_id = TA_T.actv_code_id
        LEFT JOIN PMDB.dbo.TASKACTV TA_D WITH (NOLOCK)
               ON TA_D.task_id = T.task_id AND TA_D.delete_session_id IS NULL AND TA_D.actv_code_type_id = 147
        LEFT JOIN PMDB.dbo.ACTVCODE DP WITH (NOLOCK) ON DP.actv_code_id = TA_D.actv_code_id
        LEFT JOIN PMDB.dbo.TASKACTV TA_L WITH (NOLOCK)
               ON TA_L.task_id = T.task_id AND TA_L.delete_session_id IS NULL AND TA_L.actv_code_type_id = 1599
        LEFT JOIN PMDB.dbo.ACTVCODE LC WITH (NOLOCK) ON LC.actv_code_id = TA_L.actv_code_id
        LEFT JOIN PMDB.dbo.RSRC     R  WITH (NOLOCK) ON R.rsrc_id  = TR.rsrc_id
        LEFT JOIN PMDB.dbo.ROLES    RL WITH (NOLOCK) ON RL.role_id = TR.role_id
        LEFT JOIN PMDB.dbo.CALENDAR C  WITH (NOLOCK) ON C.clndr_id = T.clndr_id
WHERE   TR.delete_session_id IS NULL
  AND   TR.proj_id IN (7447, 7448, 7449)
  AND  (TM.short_name LIKE '6%' OR TM.short_name LIKE '7%')
ORDER BY [Project], [Team], [Activity ID]
"])
in
    Source
```

### 1.6 Query B SQL (B114–B136)
```
let
    Source = Sql.Database("p6-pmdb", "PMDB", [Query = "
SELECT  P.proj_short_name                       AS [Project],
        CASE WHEN F.proj_id IN (7447, 7448, 7449) THEN 'In Scope' ELSE 'Other Project' END AS [Project Group],
        FD.fin_dates_name                       AS [Period Name],
        FD.start_date                           AS [Period Start],
        FD.end_date                             AS [Period End],
        TM.short_name                           AS [Team],
        SUM(F.act_qty)                          AS [Actual Hrs],
        COUNT(DISTINCT F.task_id)               AS [Activities Worked]
FROM    PMDB.dbo.TRSRCFIN F WITH (NOLOCK)
        JOIN PMDB.dbo.FINDATES FD WITH (NOLOCK) ON FD.fin_dates_id = F.fin_dates_id
        JOIN PMDB.dbo.PROJECT  P  WITH (NOLOCK) ON P.proj_id       = F.proj_id
        LEFT JOIN PMDB.dbo.TASKACTV TA WITH (NOLOCK)
               ON TA.task_id = F.task_id AND TA.delete_session_id IS NULL AND TA.actv_code_type_id = 1571
        LEFT JOIN PMDB.dbo.ACTVCODE TM WITH (NOLOCK) ON TM.actv_code_id = TA.actv_code_id
WHERE   FD.start_date >= DATEADD(WEEK, -156, GETDATE())
  AND  (TM.short_name LIKE '6%' OR TM.short_name LIKE '7%')
GROUP BY P.proj_short_name, F.proj_id, FD.fin_dates_name, FD.start_date, FD.end_date, TM.short_name
ORDER BY [Period Start], [Team], [Project]
"])
in
    Source
```

### 1.7 What the SQL implies (used as rules below)
- **Team is never blank** in either query: the `WHERE TM.short_name LIKE '6%' OR '7%'` turns the LEFT JOIN into
  an inner filter. "Missing team" (P6-12) can only occur in hand-edited files → keep the check, expect 0.
- **Team ∈ 6xxx/7xxx text** (activity code type 1571, `short_name` is text). Department = type 147, Location = 1599.
- Query A is restricted to proj_id 7447/7448/7449 (= S.040/S.041/S.042); `Project Group = 'In Scope'` in Query B
  is defined by the same proj_ids, so it identifies S.040–S.042 regardless of the short name.
- Query B groups by **proj_id** as well as short name; (Project, Period Start, Team) is still unique in both pulls.
- Query B window = `start_date >= GETDATE() − 156 weeks`, i.e. **relative to the refresh moment, not the data
  date** → the first week drops off and new weeks appear between pulls (§3.2).
- Rows are pre-sorted: Query A by Project, Team, Activity ID (0 out-of-order adjacent pairs in both pulls,
  ordinal compare); Query B by Period Start, Team, Project.
- Status is TASK-level (`T.status_code`), so all assignments of one task share it (P6-20 = 0 by construction).
- Actual Hrs = `ISNULL(reg,0)+ISNULL(ot,0)` → never null (0 instead).

---

## 2. Physical layout and cell types

### 2.1 Header rows, column order, title rows
- **No title rows.** Header is **row 1, starting at A1**, in all four sheets. Data starts at row 2. No blank rows,
  no totals row (`totalsRowShown="0"`).
- Each sheet is an **Excel table of type `queryTable`**: Query2 & P6_Data → table name **`Query2`** (same
  `xr:uid {550ADB32-…}` in both files); Query3 & P6_History → table name **`Query3`** (`{FB3B642C-…}`). Defined
  names `ExternalData_1` cover the table range. Table names are a reliable detection hint, the sheet name is not.
- Assignment header (28 columns, A–AB), identical in Query2 and P6_Data:
  `Project | task_id | taskrsrc_id | Activity ID | Activity Name | Status | Activity Type | WBS | Team | Department | Location | Resource ID | Role | Budget Hrs | Actual Hrs | Remaining Hrs | Planned Start | Planned Finish | Actual Start | Actual Finish | Remaining Start | Remaining Finish | Early Start | Early Finish | Late Finish | Total Float Hrs | Calendar Hrs/Week | Data Date`
  (note the lower-case `task_id`, `taskrsrc_id` without aliases).
- History header (8 columns, A–H), identical in Query3 and P6_History:
  `Project | Project Group | Period Name | Period Start | Period End | Team | Actual Hrs | Activities Worked`
- The Rebalancing workbook's formulas read these sheets **by column position** via defined names
  (`d_Proj`=A, `d_Status`=F, `d_Team`=I, `d_Budget`=N, `d_Actual`=O, `d_Rem`=P, `d_Start`=U, `d_Fin`=V,
  `d_Float`=Z, `d_DataDate`=AB; `h_Proj`=A, `h_Start`=D, `h_Team`=F, `h_Hrs`=G), each sized by `COUNTA(col A)`.
  The app should match by **header name** and report missing/extra/reordered columns.

### 2.2 Cell types (raw OOXML census, header cells are all shared strings `t="s"`)

| Columns | Stored as | Notes |
|---|---|---|
| Project, Activity ID, Activity Name, Status, Activity Type, WBS, Team, Department, Location, Resource ID, Role; Project Group, Period Name, Team | **shared strings** (`t="s"`) | **Team, Department and Resource ID are text in every cell** (Team 100% numeric-looking text, e.g. `"632"`, `"6100"`; Department includes `"P600"`). One Activity ID is all digits – also text. No leading/trailing spaces in any column. |
| task_id, taskrsrc_id, Budget/Actual/Remaining Hrs, Total Float Hrs, Calendar Hrs/Week; Actual Hrs, Activities Worked | numbers | integers for ids, Calendar, Activities Worked; hours may be fractional (e.g. Remaining 40467.177496). |
| All 10 date columns (Query A) and Period Start/End (Query B) | **numbers (Excel serials)**, no text dates anywhere | number format differs by file **and by row** (below). |
| Period Name | text `YYYY-MM-DD` | always equal to Period Start's date (27,495/27,495). |

Number formats on date cells:
- Query2: `m/d/yy h:mm` (built-in 22); Query3: `m/d/yy h:mm`.
- P6_Data: `dd\-mmm\-yy\ hh:mm` for rows 2–18,529 **and no style at all (General) for rows 18,530–18,561** (32 rows);
  P6_History: `dd\-mmm\-yy` for rows 2–26,824 and **General for rows 26,825–27,496** (672 rows).
  The unstyled rows are exactly the rows beyond the previous table extent (18,529 / 26,824 = the Query2/Query3
  extents) – the table grew on refresh and Excel did not extend the formatting. **A reader that relies on number
  formats to recognise dates (e.g. SheetJS `cellDates`) will get plain numbers for those rows → decode date
  columns by header, always from the raw serial.**
- Blank cells: Query2 writes empty styled `<c>` elements (no `<v>`); P6_Data omits blank cells entirely. Both
  must read as null.
- Times of day are real: Planned/Remaining/Early Start mostly 06:00 (`.25`), finishes 14:30 (`.604167`); other
  observed: 10:48, 06:48, 14:18, 09:12, 10:00, 08:24, 06:05. Actual Start/Finish are midnight (8,854 / 8,009) with
  a few 06:00/14:30. Data Date, Period Start/End are midnight.

### 2.3 Column completeness rules (P6_Data; Query2 identical pattern)
| Status | rows | Actual Start | Actual Finish | Remaining/Early/Late dates, Float | Remaining > 0 |
|---|---|---|---|---|---|
| Completed | 8,017 | 8,016 | 8,016 | none (0) | 0 |
| In Progress | 853 | 853 | 0 | 853 | 812 |
| Not Started | 9,690 | 0 | 0 | Remaining 9,690; Early/Late/Float 9,687 | 8,353 |

- 1 Completed row has **no Actual Start and no Actual Finish** (Query2: 0).
- 3 Not Started rows have Remaining dates but blank Early/Late/Float (Query2: 0).
- Total Float blank ⇔ Early dates blank (8,020 rows). Planned Start/Finish never blank.

---

## 3. Query2 vs P6_Data, Query3 vs P6_History – same export or different pulls?

**Different pulls of the same two queries.** Same SQL, same table identities, same data date (46341) – but the
Manhour workbook was refreshed later. An upload therefore must be treated as "one refresh", and two uploads with
the same data date can still differ.

### 3.1 Assignments (key `taskrsrc_id`, unique in both, 0 duplicates)
| | Query2 | P6_Data |
|---|---|---|
| Rows | 18,528 | 18,560 |
| Per project | S.040 7,040 · S.041 6,070 · S.042 5,418 | S.040 7,052 · S.041 6,082 · S.042 5,426 |
| Budget / Actual / Remaining | 4,300,710.09 / 1,995,827.06 / 2,564,646.93 | 4,245,125.84 / 1,995,838.06 / 2,478,918.89 |
| Data Date | 46341 (all rows) | 46341 (all rows) |
| Status NS / IP / C | 9,659 / 926 / 7,943 | 9,690 / 853 / 8,017 |

- Common 18,522; **only in Query2: 6** (all S.041/S.042 Not Started, teams 623, 624, 634; 660 h budget);
  **only in P6_Data: 38** (37 Not Started + 1 Completed; teams 615, 618, 623, 624, 633, 635, 646, 665, 743;
  1,950 h budget/remaining). They are interleaved (sheet rows 390–18,395), not appended.
- Changed values on common keys: Activity Name 1,072 (renames – bracket codes added, wording changed);
  Status 73 (all In Progress → Completed, with Actual Finish filled, dates up to 15 Nov); Team 12 (632→633 ×10,
  6600→665 ×2); Location 10 (A6/A7→B0); Budget 357 (net −56,874.25; 77 up/280 down); Actual 2 (+11.0);
  Remaining 498 (net −87,018.04); Planned Start 21, Planned Finish 39, Remaining Start 94, Remaining Finish 118,
  Early Start 94, Early Finish 110, **Late Finish 1,543 (+38 days median; S.040 project end moved from 25 Apr to
  2 Jun 2028)**, Total Float 1,570 (+216 h median). task_id and Activity ID never change for a taskrsrc_id.
- Only 408 rows keep the same sheet row number → never diff by position.

### 3.2 History (key Project + Period Start + Team, unique in both)
| | Query3 | P6_History |
|---|---|---|
| Rows | 26,823 | 27,495 |
| Periods | 154, 2023-11-27 … 2026-11-30 | 154, 2023-12-04 … 2026-12-07 |
| Projects | 41 | 42 (+ `S.041-1`) |
| Hours / Activities | 12,663,943.10 / 161,104 | 13,159,712.75 / 168,476 |

- Common keys 26,664. **Only in Query3: 159** rows = the whole first week 2023-11-27 (68,146.5 h) that fell out
  of the rolling 156-week window. **Only in P6_History: 831** = new project **`S.041-1`** (785 rows,
  563,936.15 h, "Other Project", periods 2025-09-29…2026-11-30 – a P6 copy of S.041), + S.040 19 rows (11 h,
  periods 2026-11-02…12-07), + S.041 27 rows (0 h, period 2026-12-07).
- Changed on common keys: Actual Hrs 1 row (−31 h, period 2026-07-20); Activities Worked 4 rows (+4);
  Project Group, Period Name, Period End: 0.
- Window arithmetic: Query3's first period 2023-11-27 ⇒ refreshed between 16 and 23 Nov 2026; P6_History's
  2023-12-04 ⇒ between 23 and 30 Nov 2026. Both pulls nevertheless contain periods starting **after** the
  refresh date (Query3 up to 30 Nov; P6_History up to 7 Dec) – hours booked into future financial periods.

### 3.3 What an upload looks like / what the parser must tolerate
- **Assignments upload** = one sheet, header in row 1, 28 named columns, ~18.5k rows, one Data Date (all three
  projects equal), unique taskrsrc_id. Tolerate: any row order; date cells with any number format or none;
  blank cells present-empty or absent; row-count changes; renamed activities; new/removed assignments; status
  progress without a data-date change. The data date alone does **not** identify a pull → X-04/X-05 must also
  compare content (e.g. hash, row count, totals) and diff by `taskrsrc_id`.
- **History upload** = one sheet, header row 1, 8 columns, ~27k rows, 154 weekly periods. Tolerate: a sliding
  window (first week drops, new weeks appear), new copy projects appearing, small edits in closed weeks
  (X-05 should report them: 1 hours change, 4 activity-count changes here), periods after the data date, missing
  weeks. Diff by (Project, Period Start, Team).
- Sheet names vary (Query2/P6_Data, Query3/P6_History); detect by header set (and table name `Query2`/`Query3`).

---

## 4. Column profiles

Full profiles (nulls, distinct, min/max, sums, zeros, negatives, top values, time-of-day mix) for all 72 columns
are in `p6-profile.json › profiles`. Activity ID/Name values are deliberately not listed (shape statistics only).

### 4.1 Assignments (P6_Data; Query2 in brackets where different)
| Column | Nulls | Distinct | Min – Max / values |
|---|---|---|---|
| Project | 0 | 3 | S.040 7,052 · S.041 6,082 · S.042 5,426 |
| task_id | 0 | 18,308 [18,294] | 8,763,877 – 15,573,118; 244 tasks have >1 assignment |
| taskrsrc_id | 0 | 18,560 (unique) | 6,036,248 – 12,414,443 |
| Activity ID | 0 | 18,305 [18,291] | 1–18 chars; 3 IDs are reused across projects (never within one project) |
| Activity Name | 0 | 14,531 | 11–114 chars; 12,081 end with a bracket code `[…]` (see §7.4) |
| Status | 0 | 3 | Not Started 9,690 · Completed 8,017 · In Progress 853 |
| Activity Type | 0 | 1 | `TT_Task` only (no milestones, LOE or WBS summary) |
| WBS | 0 | 3,231 | 12–24 chars; see §4.3 |
| Team | 0 | 80 | text, 3–4 digits; §7 |
| Department | 5 | 11 | 6300 7,499 · 6600 2,329 · 7100 2,148 · 6400 2,047 · 6100 1,595 · 6500 920 · 6900 830 · 6700 514 · 6800 337 · 6200 328 · P600 8 |
| Location | 2,193 [2,177] | 43 | L0 1,612 · G0 1,531 · H0 1,493 · A5 1,124 · L0/M0 955 · B0 834 · I0 739 · D4 687 · E0 598 · C6 577 · M0 458 · C5 447 · C7 394 · A6 391 · A4 382 · F6 380 · A2 368 · C3 330 · A1 310 · I3 270 · C2 270 · A3 264 · F1 239 · A7 210 · F3 182 · D2 181 · D1 180 · D3 164 · SA 153 · F5 142 · K0 119 · F2 93 · J2 73 · J1 63 · J4 47 · I4 46 · E1 36 · G0/H0 10 · C1 6 · PREFAB 3 · J0 3 · I1 2 · B1 1 (multi-values `L0/M0`, `G0/H0`) |
| Resource ID | 0 | 84 [83] | text, 3 digits; 73 team codes + 6x0 supervisors (600, 610, 620 … 690) + 300, 310, 720 |
| Role | 17,284 | 6 | Paint 355 · Fit 317 · Weld 251 · BoundTest 222 · StrOut 108 · Super 23 (1,276 rows = 6.9%) |
| Budget Hrs | 0 | 1,074 | 0 – 49,598; Σ 4,245,125.84; zeros 1,781 |
| Actual Hrs | 0 | 2,385 | 0 – 34,259; Σ 1,995,838.06; zeros 10,512 |
| Remaining Hrs | 0 | 1,249 | 0 – 40,467.18; Σ 2,478,918.89; zeros 9,395 |
| Planned Start / Finish | 0 / 0 | 712 / 1,036 | 2024-03-14 06:00 – 2028-05-05 06:00 / 2024-04-04 14:30 – 2028-06-02 14:30 |
| Actual Start / Finish | 9,691 / 10,544 | 590 / 611 | 2024-03-15 – 2026-11-14 / 2024-08-12 – **2027-02-10** |
| Remaining Start / Finish | 8,017 / 8,017 | 257 / 462 | 2026-11-16 06:00 – 2028-05-05 / 2026-11-16 06:00 – 2028-06-02 14:30 [Query2 RF min 2026-11-09] |
| Early Start / Finish | 8,020 | 257 / 461 | same range as Remaining |
| Late Finish | 8,020 | 163 | 2027-01-25 – 2028-06-02; top 2028-02-01 (3,288), 2027-07-29 (3,140), 2028-06-02 (1,446) |
| Total Float Hrs | 8,020 | 375 | −504 – 3,880 [3,616]; negatives 40; zeros 3 |
| Calendar Hrs/Week | 0 | 2 | 40 (18,499) · 48 (61, all team 671) |
| Data Date | 0 | 1 | 46341 = 2026-11-15 00:00 |

Per project (P6_Data, all teams): S.040 B 1,536,292.05 / A 1,432,113.41 / R 290,563.87; S.041 1,410,635.54 /
562,856.15 / 891,293.78; S.042 1,298,198.25 / 868.50 / 1,297,061.24. Teams 6* only: S.040 R 272,357.67;
S.041 742,789.48; S.042 1,148,704.24; **Σ 2,163,851.39** (= the Rebalancing "P6 remaining" golden).
Query2 6* remaining Σ 2,249,579.43.

### 4.2 History (P6_History)
| Column | Nulls | Distinct | Values |
|---|---|---|---|
| Project | 0 | 42 | §5 |
| Project Group | 0 | 2 | Other Project 24,158 · In Scope 3,337 (= S.040, S.041, S.042 only) |
| Period Name | 0 | 154 | `YYYY-MM-DD` text = Period Start |
| Period Start | 0 | 154 | 2023-12-04 – 2026-12-07, all Mondays, midnight |
| Period End | 0 | 154 | Start + 6 (Sunday 00:00) for 27,495/27,495 |
| Team | 0 | 91 | text, 3–4 digits; §7 |
| Actual Hrs | 0 | 5,153 | −18,413.5 – 26,550; Σ 13,159,712.75; zeros 777; negatives 215; fractional 15,104 |
| Activities Worked | 0 | 124 | 1 – 433 (never 0); Σ 168,476 |

By first digit: 6* 26,172 rows / 11,586,621.92 h; 7* 1,323 rows / 1,573,090.83 h. By code length: 3-digit 24,314
rows / 12,576,573.95 h; 4-digit 3,181 rows / 583,138.80 h.

### 4.3 WBS
- Every WBS starts with `<Project>.` (18,560/18,560) and the project code itself contains a dot (`S.040`), so a
  naive split gives `S` as level 1. **Rule: strip the project prefix, then split on `.`; level 1 = project.**
- Depth (project = 1 level): 6 levels 18,535 · 5 levels 4 · 4 levels 15 · 3 levels 6.
- Level 1–2: S.040.07 7,046 · S.040.06 6 · S.041.07 6,081 · S.041.08 1 · S.042.07 5,426.
- Level 3 (7 values): BLK 13,447 · ZOO 2,208 · Z01 1,297 · GEN 1,123 · TAC 478 · 300 6 · 100 1.
  **`ZOO` is spelt with letter O** next to `Z01` – keep as-is (it's a real P6 code), do not "fix".
- Level 4: 86 distinct (top DCNS 1,227 · 1000 1,124 · EA00 658 · H11C 523 …); level 5: 25 (001, 002, 003 …, OUT,
  STR, DTS …); level 6: 16 (02, 01, 14, 05, 04, 00 …, HO, MC).

---

## 5. Projects – every observed code (P6_History, plus P6_Data)

Proposed canonical hull, copy flag and evidence. "Dup" = share of the project's rows (Period Start, Team, Actual
Hrs, Activities Worked) that exist **identically** in another project. Counted = in the workbook's "Hulls counted
in capacity history" list (Inputs H44:H55: S.033, S.034, S.035, S.036, S.037, S.038, S.040, S.041, S.042, ST02,
T.120, T.121 – there is no S.039 in the list or the data).

| Project (raw) | Canonical | Suffix | isCopy | Counted | Hist rows | Hist hours | 6* hours | Periods | Exact duplicate evidence |
|---|---|---|---|---|---|---|---|---|---|
| `S.033` | S033 | | no | yes | 65 | 6,070.92 | 6,070.77 | 2023-12-04…2024-06-17 | |
| `S.034` | S034 | | no | yes | 976 | 280,956.55 | 216,237.55 | 2023-12-04…2024-09-30 | |
| `S.035` | S035 | | no | yes | 2,236 | 781,709.11 | 670,383.61 | 2023-12-04…2025-10-13 | |
| `S.036` | S036 | | no | yes | 3,521 | 1,197,432.45 | 1,022,680.45 | 2023-12-04…2026-09-14 | |
| `S.036-2` | S036 | 2 | yes | no | 2,294 | 833,834.36 | 793,579.61 | 2023-12-04…2025-05-19 | 99.39% of rows in S.036 (822,584.61 h); diverges from 2024-10-07 |
| `S.037` | S037 | | no | yes | 2,988 | 1,359,787.80 | 1,245,574.35 | 2024-01-29…2026-11-30 | |
| `S.037-JJS SIM` | S037 | JJS SIM | yes | no | 284 | 111,927.91 | 111,927.91 | 2024-01-29…2024-11-25 | 99.30% in S.037 |
| `S.038` | S038 | | no | yes | 3,167 | 1,386,755.75 | 1,296,562.75 | 2023-12-04…2026-09-07 | |
| `S.038 - B4` | S038 | B4 | yes | no | 1,211 | 494,389.62 | 492,835.62 | 2023-12-04…2025-01-13 | 99.59% in S.038 |
| `038 - IMS - 12/25` | S038 | IMS - 12/25 | yes | no | 37 | 109,241.63 | 12,950.80 | 2025-02-24…2025-12-29 | **no `S.` prefix**; 100% = S.038 - IMS - 01/26 = S.038 - IMS - 02/26 |
| `S.038 - IMS - 01/26` | S038 | IMS - 01/26 | yes | no | 37 | 109,241.63 | 12,950.80 | 2025-02-24…2025-12-29 | identical to 038 - IMS - 12/25 |
| `S.038 - IMS - 02/26` | S038 | IMS - 02/26 | yes | no | 37 | 109,241.63 | 12,950.80 | 2025-02-24…2025-12-29 | identical to 038 - IMS - 12/25 |
| `S.038 - IMS - 10/25` | S038 | IMS - 10/25 | yes | no | 20 | 53,997.89 | 10,035.80 | 2025-02-24…2026-06-29 | = 8/25 = 9/25 |
| `S.038 - IMS - 10/25-1` | S038 | IMS - 10/25-1 | yes | no | 27 | 84,448.09 | 10,665.80 | 2025-02-24…2025-10-27 | = 10/25-2; ⊂ 11/25, 12/25 |
| `S.038 - IMS - 10/25-2` | S038 | IMS - 10/25-2 | yes | no | 27 | 84,448.09 | 10,665.80 | 2025-02-24…2025-10-27 | = 10/25-1 |
| `S.038 - IMS - 11/25` | S038 | IMS - 11/25 | yes | no | 33 | 99,971.48 | 11,020.80 | 2025-02-24…2025-11-24 | ⊂ 12/25 |
| `S.038 - IMS - 3/25-1` | S038 | IMS - 3/25-1 | yes | no | 6 | 14,469.22 | 10,035.80 | 2025-02-24…2025-03-24 | = 3/25-2 = 3/25-3 = 4/25 = 4/25-1 |
| `S.038 - IMS - 3/25-2` | S038 | IMS - 3/25-2 | yes | no | 6 | 14,469.22 | 10,035.80 | same | " |
| `S.038 - IMS - 3/25-3` | S038 | IMS - 3/25-3 | yes | no | 6 | 14,469.22 | 10,035.80 | same | " |
| `S.038 - IMS - 4/25` | S038 | IMS - 4/25 | yes | no | 6 | 14,469.22 | 10,035.80 | same | " |
| `S.038 - IMS - 4/25-1` | S038 | IMS - 4/25-1 | yes | no | 6 | 14,469.22 | 10,035.80 | same | " |
| `S.038 - IMS - 4/25-2` | S038 | IMS - 4/25-2 | yes | no | 8 | 16,981.08 | 10,035.80 | 2025-02-24…2025-04-28 | = 4/25-3 = 5/25 |
| `S.038 - IMS - 4/25-3` | S038 | IMS - 4/25-3 | yes | no | 8 | 16,981.08 | 10,035.80 | same | " |
| `S.038 - IMS - 5/25` | S038 | IMS - 5/25 | yes | no | 8 | 16,981.08 | 10,035.80 | same | " |
| `S.038 - IMS - 5/25-1` | S038 | IMS - 5/25-1 | yes | no | 11 | 22,475.58 | 10,035.80 | 2025-02-24…2025-05-26 | = 5/25-Accom |
| `S.038 - IMS - 5/25-Accom` | S038 | IMS - 5/25-Accom | yes | no | 11 | 22,475.58 | 10,035.80 | same | = 5/25-1 |
| `S.038 - IMS - 6/25` | S038 | IMS - 6/25 | yes | no | 15 | 28,871.80 | 10,035.80 | 2025-02-24…2026-06-29 | 80% in 10/25 |
| `S.038 - IMS - 7/25` | S038 | IMS - 7/25 | yes | no | 18 | 49,968.33 | 10,035.80 | 2025-02-24…2026-06-29 | ⊂ 8/25, 9/25, 10/25 |
| `S.038 - IMS - 8/25` | S038 | IMS - 8/25 | yes | no | 20 | 53,997.89 | 10,035.80 | 2025-02-24…2026-06-29 | = 9/25 = 10/25 |
| `S.038 - IMS - 9/25` | S038 | IMS - 9/25 | yes | no | 20 | 53,997.89 | 10,035.80 | same | " |
| `S.040` | S040 | | no | yes | 2,506 | 1,390,397.56 | 1,299,388.69 | 2023-12-04…2026-12-07 | (assignments 7,052 rows) |
| `S.040 - REV 3 - 01/25` | S040 | REV 3 - 01/25 | yes | no | 5 | 2,437.25 | 2,437.25 | 2024-11-04…2024-12-02 | 100% in S.040 (and = REV 3 - 12/24) |
| `S.040 - REV 3 - 12/24` | S040 | REV 3 - 12/24 | yes | no | 5 | 2,437.25 | 2,437.25 | same | 100% in S.040 |
| `S.040-Prefab` | S040 | Prefab | yes | no | 455 | 83,247.75 | 83,247.75 | 2023-12-04…2025-07-28 | 91.0% in ST01/T.120, 84.2% in S.040 |
| `S.040aa-1` | S040 | aa-1 | yes | no | 2,215 | 1,232,170.19 | 1,180,000.74 | 2023-12-04…2026-09-14 | 99.14% in S.040 (1,223,453.29 h); diverges from 2026-01-26 |
| `S.041` | S041 | | no | yes | 812 | 563,936.15 | 558,166.85 | 2025-09-29…2026-12-07 | (assignments 6,082 rows) |
| `S.041-1` | S041 | 1 | yes | no | 785 | 563,936.15 | 558,166.85 | 2025-09-29…2026-11-30 | **100% identical to S.041** (new in P6_History) |
| `S.042` | S042 | | no | yes | 19 | 877.00 | 877.00 | 2026-01-26…2026-11-30 | (assignments 5,426 rows) |
| `ST01` | ST01 | | no* | no | 1,786 | 930,840.31 | 912,121.81 | 2023-12-04…2026-05-18 | **100% identical to T.120**; 94.7% in S.040 |
| `ST02` | ST02 | | no* | yes | 6 | 30.75 | 30.75 | 2025-02-24…2025-11-17 | **100% identical to T.121** |
| `T.120` | T120 | | no* | yes | 1,786 | 930,840.31 | 912,121.81 | 2023-12-04…2026-05-18 | **100% = ST01; 1,691 rows / 857,204.83 h identical to S.040** |
| `T.121` | T121 | | no* | yes | 6 | 30.75 | 30.75 | 2025-02-24…2025-11-17 | **100% = ST02** |

\* By name these are not copies; by content they are duplicates (see §5.2). Query3 has the same list minus
`S.041-1` (41 projects); row counts there are in `p6-profile.json › projectsPerSheet`.

### 5.1 Observed spellings and the spec's list
Observed suffix forms: `-2`, `-1`, `aa-1`, `-Prefab`, ` - B4`, `-JJS SIM`, ` - IMS - M/YY[-n|-Accom]`,
` - REV 3 - MM/YY`, and the prefix-less `038 - IMS - 12/25`. The spec's `S040` (no dot) does **not** occur in P6
data (it is the PSR spelling). No project short name has leading/trailing spaces.

### 5.2 Copies duplicate hours – quantified
- P6 copies carry the original's TRSRCFIN past-period actuals up to the copy date and then diverge or stop. Exact
  row duplication is the reliable detector: S.036-2 (99.4%), S.037-JJS SIM (99.3%), S.038 - B4 (99.6%),
  S.040aa-1 (99.1%), S.041-1 (100%), REV 3 snapshots (100%), IMS snapshot families (100% subsets of each other).
- **The counted list double-counts.** T.120 ≡ ST01 (identical 1,786 rows) and 1,691 of T.120's rows (857,204.83 h
  of 930,840.31 h) are identical to S.040 rows; T.121 ≡ ST02 (both counted → 30.75 h counted twice).
  Effect on the Rebalancing capacity basis (600s, counted hulls, 104-week grid ending HistEnd):

  | Counted list | Recent 26-wk avg | Best 13-wk avg (window end) |
  |---|---|---|
  | Workbook list (with T.120, T.121, ST02) | **36,461.58** | **80,379.84** (2025-12-29) |
  | without T.120/T.121 | 36,461.58 | 59,861.74 (2025-12-22) |
  | without T.120/T.121/ST02 | 36,461.58 | 59,860.99 |

  Both workbook goldens reproduce exactly with the workbook list; the Best-13 figure is inflated by ~34% by the
  T.120 duplicate of S.040 history. Recent is unaffected (T.120 stops 2026-05-18). The app must reproduce the
  workbook (golden) but raise this as a High finding (H-04b below). Query3 gives Recent 38,308.35 (HistEnd
  2026-11-30) and the same Best 13 → Recent depends on which pull is loaded.

---

## 6. Project-code normalisation (proposal)

```
1. s = collapse internal whitespace, trim.
2. Match ^(?:(ST|S|T)\s*\.?\s*)?(\d{2,3})(.*)$   (case-insensitive)
   - prefix missing and exactly 3 digits  → prefix "S"      (038 - IMS - 12/25 → S038)
   - prefix S with 2 digits               → left-pad to 3   (defensive; not observed)
   canonical = upper(prefix) + digits                       (S.040 → S040, T.120 → T120, ST01 → ST01)
3. suffix = rest with leading "-", ".", "_" and spaces removed;  isCopy = suffix ≠ ""
   sourceProject = raw string (kept verbatim; joins with the Rebalancing Inputs use the raw P6 short name)
4. Unmatched strings: canonical = raw upper-cased, isCopy = false, raise X-03 "unrecognised project code".
5. Content rule (H-04b): a non-copy whose rows are ≥ 99% identical to another non-copy's rows (or vice-versa
   ≥ 90% in the overlap period) is flagged "duplicate of …" and proposed as alias/copy – user confirms.
   Default overrides from this data: ST01 → alias of T120 (isCopy true), ST02 ↔ T121 duplicate pair.
6. Copy kind (for display): /^IMS/ → snapshot (IMS), /^REV \d+/ → snapshot (revision), /SIM/ → what-if,
   /^\d+$|^[a-z]+-\d+$/ → copy, other text (Prefab, B4, Accom) → partial/area copy.
```

Canonical groups: S033 {S.033}; S034 {S.034}; S035 {S.035}; S036 {S.036, S.036-2}; S037 {S.037, S.037-JJS SIM};
S038 {S.038, S.038 - B4, 038 - IMS - 12/25, 20 × S.038 - IMS - …}; S040 {S.040, S.040 - REV 3 - 01/25,
S.040 - REV 3 - 12/24, S.040-Prefab, S.040aa-1}; S041 {S.041, S.041-1}; S042 {S.042}; ST01; ST02; T120; T121.
**Name-based collisions among non-copies: none** (each canonical has exactly one suffix-less code). Content
collisions: ST01/T120 and ST02/T121 (exact duplicates), T120 vs S040 (94.7%). The assignment file uses only
S.040/S.041/S.042, which map 1:1. The PSR spelling `S040` maps to the same canonical.

---

## 7. Team-code facts

### 7.1 Families present
| Family | Assignment teams (P6_Data) | History teams (P6_History) |
|---|---|---|
| 60 | 600, 601, 607 | 600, 601, 602, 603, 605, 607, 608 |
| 61 | 6100, 611, 612–619 | 6100, 612–619 |
| 62 | 623, 624 | 6200, 623, 624 |
| 63 | 6300, 631–635, 637–639 | same |
| 64 | 6400, 641–649 | same |
| 65 | 6500, 651, 653–656 | 6500, 651, 653–657, 659 |
| 66 | 6600, 661–665, 667, 669 | same |
| 67 | 6700, 671–673, 676–679 | same |
| 68 | 680, 681, 682 | same |
| 69 | 6900, 693, 696–699 | 6900, 692, 693, 696–699 |
| 71 | 711–713, 715, 716, 719 | + 714 |
| 74 | 743, 744, 746–749 | + 741, 742 |
| 75 | 751, 752, 755 | + 756 |

Only in assignments: 611. Only in history: 602, 603, 605, 608, 6200, 657, 659, 692, 714, 741, 742, 756.

### 7.2 Codes not starting with 6
Only 7xx (the SQL admits nothing else): assignments 15 codes, 2,145 rows, B 441,313 / A 59,503.75 /
R 315,067.50 (P6-12 "hours excluded"); history 19 codes, 1,323 rows, 1,573,090.83 h. 7xx families are 71, 74, 75
(no 72/73). All 7xx assignments sit in Department 7100.

### 7.3 Four-digit codes, P600, supervisors
- **Department codes used as Team** (activities coded at department level): assignments 6100, 6300, 6400, 6500,
  6600, 6700, 6900 (35 rows; B 82,490 / A 36,490.75 / R 42,171.64); history 6100, 6200, 6300, 6400, 6500, 6600,
  6700, 6900 (3,181 rows, 583,138.80 h; counted hulls 2,108 rows / 378,229.65 h). No 6800 as Team.
- **They are not roll-ups of the 3-digit rows**: in 0 of 3,181 history rows does a 4-digit value equal the sum of
  its family's 3-digit rows for that project-week (each TRSRCFIN row has exactly one 1571 code). Adding them is
  correct (no double counting); they belong to a family (first two digits) but to no team. The workbook includes
  them in every "6*"/"61*" SUMIFS.
- **Department column values**: 6100, 6200, 6300, 6400, 6500, 6600, 6700, 6800, 6900, 7100, P600 (+5 blank).
  `P600` holds teams 600, 601, 607 (8 rows) – it is the normal department of family 60.
- **Supervisors 6x0**: as Team only 600 and 680 occur (both files). 610, 620, 630, 640, 650, 660, 670, 690 occur only
  as **Resource ID** – notably every 4-digit Team row carries its supervisor resource (6100→610, 6300→630,
  6400→640, 6500→650, 6600→660, 6700→670, 6900→690; 34 of 35 rows). Non-team Resource IDs: 300, 310, 720 (+ the 6x0s).
- Expected department rule (used for P6-13): 60x → P600; 6[1-9]x → 6[1-9]00; 6[1-9]00 → itself; 7xx → 7100.

### 7.4 Activity-name bracket codes
12,081 names end with `[code]`: 6300 4,844 · 6100 1,587 · 6400 1,359 · 6600 1,347 · 6500 900 · 6900 829 · 6700 505 ·
6800 337 · 6200 280 · HE00 29 · SE00 23 · SU00 20 · UO00 11 · UK00 7 · ` 6100` (leading space) 1 · `660` 1 · 7300 1.
92 bracket codes ≠ the row's Department (Query2: 69). Useful as a supplementary consistency check, never as source.

---

## 8. Checks quantified on the real data (default thresholds)

Unless stated: P6_Data, data date 46341, plan start 46342, hours tolerance 0.005 h. [Query2 in brackets.]

### 8.1 P6 assignment checks
| Id | Definition used | Result |
|---|---|---|
| P6-01 | EAC = A + R vs B | **A+R ≠ B: 8,137 rows (43.8%)** [8,160, 44.0%]; over 4,471 rows +536,310.38 h; under 3,666 rows −306,679.27 h. Growth ≥ 15% (B > 0): 3,086 rows, B 542,402.16, EAC 982,164.26, VAC −439,762.10 [3,174]. By hull EAC/B−1: S.040 +12.13%, S.041 +3.09%, S.042 −0.02%. By family: 60 +24.9%, 61 +16.3%, 62 +4.1%, 63 +4.8%, 64 +10.3%, 65 +9.6%, 66 +2.6%, 67 +1.7%, 68 +15.3%, 69 +3.1%, 71 −22.6%, 74 +9.3%, 75 +18.0%. Historical overrun (completed, 6*, excl. 607/655) **16.5166%** (workbook 16.517%); without the exclusion 18.86%. |
| P6-02 | Completed and R > 0 | 0 |
| P6-03 | Not Started and (A > 0 or Actual Start) | 0 |
| P6-04 | B = 0 and (A > 0 or R > 0) | **269 rows, A 73,255.75 h, R 3,749.80 h** [270; 73,409.25; 4,109.49]. All 269 have A > 0; 59 also R > 0. 1,781 zero-budget rows in total, 1,512 all-zero placeholders. |
| P6-05 | In Progress and R = 0 | 41 rows (B 9,515, A 2,422.75) [43] |
| P6-06 | R > 0 and Remaining Start = Remaining Finish | 795 rows, R 267,874.39 [812]; same calendar day 1,640 rows / 290,007.04 h |
| P6-07 | Workbook definition: share of 6* remaining on S.040–S.042 with **Remaining Finish < PlanStart + 7** | **6.885%** (148,982.23 of 2,163,851.39 h) [8.019%] → Info (> 5%). Per team: Review (> 15%) 612, 613, 615, 618, 619, 634, 655, 656, 661, 662, 667; Info (5–15%) 616, 617, 624, 632, 638, 653, 654, 663, 664, 677 (58 teams with remaining). Alternative measures: Remaining Start in first week 32.80%; Remaining Start on 16 Nov 31.60%. |
| P6-07b | "Dated on the first day after the data date" | 3,581 rows start exactly 16 Nov 06:00 [3,635]: **In Progress 848 of 853 (99.4%)**; Not Started 2,733 of 9,690 (28.2%; 588,643.36 h = 26.3% of NS remaining). |
| P6-08 | 6* R > 0 with RF after milestone month end (S.040 Mar-27, S.041 Sep-27, S.042 Feb-28) | S.040 38 rows / 105,595.95 h (latest RF 2028-06-02); S.041 4 rows / 3,165 h (latest 2027-10-27); S.042 0 (latest 2028-02-03) [S.040 105,746.18; S.041 3,665] |
| P6-09 | Float ≤ 0 on R > 0 | 32 rows, 180,086.20 h (7.26% of remaining); negative 31 rows / 179,967.20 h. Hours-weighted float 33.21 weeks (÷40) [32.36]. Teams ≥ 30% no-float: 600, 614, 631, 665, 6900, 693, 697, 699. 1 row with R > 0 and blank float. |
| P6-10 | Actual dates vs data date | Actual Start after DD 0; **Actual Finish after DD 1 row (2027-02-10)**; AF without AS 0; AS > AF 0; 1 Completed row with neither date. |
| P6-11 | Finish < start | planned 0, remaining 0, early 0 [Query2: remaining 2; 1 RF before plan start] |
| P6-12 | Team missing / not 6* | missing 0; not 6*: 2,145 rows, B 441,313 / A 59,503.75 / R 315,067.50 (all 7xx). 4-digit teams 35 rows. |
| P6-13a | Team ≠ Resource ID (Info) | **300 rows**, B 136,329.75 / A 41,865.75 / R 67,596.64 [284]: resource is a 6x0 supervisor 54 rows (R 46,654.64); same family 88; other family 158 (e.g. Team 618 with 661/662/663/667: 79 rows) |
| P6-13b | Department ≠ expected (rule §7.3) | **16 rows**, B 1,083.60 / A 2,340.25 / R 772.87: 607→6600 ×2, 607→6700 ×1, 607→7100 ×2 (all 0 h); 615→6600 (A 265); 618→6600 ×2; 662→6100; 667→6100 (A 394.5); 669→7100 (A 1,616); blank department ×5 (616, 618, 619, 662, 663). 607 under P600 (2 rows, A 22,341) is **not** a mismatch. |
| P6-14 | Duplicates | taskrsrc_id 0; same task + resource 0; 244 tasks have several assignments (different resources); 3 Activity IDs reused across projects, 0 within a project |
| P6-15 | Data date per project | all three = 46341 (both pulls) → 0 |
| P6-16 | Calendar ≠ 40 | 61 rows (all team 671, 48 h/week), B 92,236 / A 102,791.5 / R 1,758 |
| P6-17 | Back-charge 607, 655 | 56 rows: B 1,509 / **A 35,552** / R 552.16 → 0.04% of budget, 1.78% of actual. Completed: 607 2 rows B 148/A 22,341; 655 24 rows B 733/A 12,799. Excluding them moves the historical overrun from 18.86% to 16.52%. |
| P6-18 | RF − PF (days), R > 0 | 9,165 rows: 759 later (> 0.5 d), 47 earlier; median 0; hours-weighted mean +3.54 d; max +608 d; min −77 d [829 later; +3.93 d] |
| P6-19 | Top 1% of remaining | threshold 2,525.67 h; 92 rows hold 582,372.33 h (23.5% of remaining); max 40,467.18; remaining duration p99 136.35 d, max 444.35 d |
| P6-20 | Status differs within a task | 0 (status is task-level in the SQL) |
| P6-21 | need = team R (6*, S.040–42) ÷ max(1, weeks plan start→latest RF); recent = counted-hull history, Period Start > HistEnd − 182, ÷ 26 | 58 teams; need > recent: 41 teams; need > 1.5× recent: 32; no recent history: 600, 6100, 611, 631, 6900, 699. (Exact lists in JSON. Note: HistEnd = 2026-12-07 is after the data date; a window ending at the data date gives 37 teams.) |

### 8.2 P6 history checks (P6_History [Query3])
| Id | Definition used | Result |
|---|---|---|
| H-01 | Actual Hrs < 0 | **215 rows, −223,687.19 h** (min −18,413.5) [212; −222,957.99]. Teams 6*: **179 rows** (workbook Results shows 179), −205,768.94 h; 7xx 36 rows. Counted hulls 177 rows / −214,446.87 h. Biggest: S.038 65 rows −124,729.17; S.035 21 rows −59,442.25. Also 777 zero-hour rows (Activities Worked ≥ 1). |
| H-02 | Period Start > data date | **4 periods** (16, 23, 30 Nov, 7 Dec 2026; workbook shows 4), 410 rows, **271,786.00 h** (6*: 384 rows, 249,012.55 h): S.037 22,662.2, S.040 51,089.3, S.041 99,007.25, S.041-1 99,007.25, S.042 20. [Query3: 3 periods, 262 rows, 172,767.75 h]. The period containing the data date is 2026-11-09. The 7 Dec week has 45 rows but only 11 h. |
| H-03 | Calendar | 154 of 158 Mondays present; **missing weeks 2023-12-18, 2024-12-23, 2026-01-19, 2026-07-06** (same in Query3). Start not Monday 0; End ≠ Start + 6 0; Period Name ≠ Start 0; non-midnight 0. |
| H-04 | 6* hours on non-counted projects, Period Start > HistEnd − 182 | **699,378.43 h** (workbook shows 699,378.43): S.040aa-1 209,003.57, S.041-1 490,374.86 [Query3: 232,739.07, only S.040aa-1]. All-time non-counted 6* hours 4,358,496.59. |
| H-04b | Exact-duplicate projects (row tuple Period Start, Team, Actual Hrs, Activities Worked) | ≥ 99% duplicated: S.041-1 (100% of S.041), ST01 = T.120, ST02 = T.121, 2 REV 3 snapshots, 20 of 22 IMS snapshots, S.038 - B4 99.59%, S.036-2 99.39%, S.037-JJS SIM 99.30%, S.040aa-1 99.14%; counted-vs-counted: T.120 94.68% in S.040 (857,204.83 h), T.121 = ST02. |
| H-05 | Weekly series, missing weeks = 0; spike v > 2 × median(previous 13 weeks), median > 0; reversal ≤ −0.5 × (v − median) within next 2 weeks | Per project × team (counted hulls, 6*): 3,147 spikes, **13 spike-and-reversal events** (spike 35,710.65 h, reversals −35,346.82 h). Per team (summed over counted hulls): 1,261 spikes, **31 events** (180,656.70 h / −175,714.46 h). [Query3: 3,164 / 13; 1,267 / 31] |
| H-06 | 4-digit team codes | 8 codes, 3,181 rows, 583,138.80 h (counted hulls 2,108 rows, 378,229.65 h). Not roll-ups (0 sum matches) → Info "department-level bookings; family only". |
| H-07 | hours ÷ Activities Worked, rows with hours > 0; modified z on log(h/act) within team, \|z\| > 3.5, teams with ≥ 10 rows | 26,503 rows: median 74.32, p90 290.88, p99 1,408.25, max 7,882.48 h/activity; **568 outliers** [551]; 9,910 rows > 100 h/act; 4,353 > 200. |

### 8.3 Rebalancing "Data checks" reproduced from P6_Data/P6_History
P6_Data rows 18,560 · P6_History rows 27,495 · Team stored as text · first-week share 6.885% · history weeks after
data date 4 · 600s negative history rows 179 · 600s hours last 26 weeks on hulls not counted 699,378.43 ·
remaining 600s on S.040–S.042 2,163,851.39 · historical overrun 16.5166% · Recent 26 36,461.58 · Best 13 80,379.84.
(Workbook "last 26 weeks" = Period Start > MAX(Period Start) − 182, i.e. it ends at 7 Dec 2026 – after the data
date – and counts missing weeks as zero.)

---

## 9. Corrections to the spec (§4.1, §4.3, §8.3, §8.4)

1. **Row counts**: Query2 18,528 data rows; P6_Data 18,560; **Query3 26,823 (not 26,824); P6_History 27,495
   (not 27,496)** – the spec counted the header row.
2. **Query2/Query3 and P6_Data/P6_History are different refreshes** of the same queries (same data date 46341):
   38/6 assignments added/removed, 1,072 renames, 73 completions, −87,018 remaining hours; history window shifted
   one week and gained the copy project S.041-1. Uploads must be diffed by key, never assumed identical.
3. **"Most not-started work is dated on the first day after the data date" is wrong.** 28.2% of Not Started
   rows (26.3% of their hours) start 16 Nov; it is **In Progress** work that is stacked there (848 of 853, 99.4%).
   Overall 3,581 assignments / 31.6% of 600s remaining start at 16 Nov 06:00. The workbook's overdue measure is
   *Remaining Finish < plan start + 7* = 6.885%.
4. **"607 under 7100/6700/P600"**: P600 is 607's normal department (P600 = family 60: 600, 601, 607). Real
   607 mismatches: 6600 ×2, 6700 ×1, 7100 ×2 (all 0 h). The larger mismatches are 669→7100 (1,616 h actual),
   667→6100, 615→6600, plus 5 blank departments.
5. **Department roll-up codes are not roll-ups.** 6100…6900 appear as *Team* values in assignments (7 codes, 35
   rows) and history (8 codes, 583,139 h); they never equal the sum of their family and must be **added**, not
   de-duplicated. Assign to family, not team. H-06 becomes Info.
6. **Department values** are 6100–6900 (incl. 6200, 6800), **7100** (all 7xx) and **P600**; 5 blanks. Text.
7. **Supervisor codes 6x0** appear as Team only for 600 and 680; 610…690 only as Resource IDs.
8. **Role** is not "mostly Super": Paint 355, Fit 317, Weld 251, BoundTest 222, StrOut 108, Super 23 (1,276 rows).
9. **Location** has 43 values (A1–A7, B0–B1, C1–C7, D1–D4, E0–E1, F1–F6, G0, H0, I0–I4, J0–J4, K0, L0, M0,
   L0/M0, G0/H0, SA, PREFAB); 2,193 blanks (11.8%).
10. **Calendar Hrs/Week** is 40 or 48 (61 rows, team 671 only).
11. **WBS** begins with the project code (`S.040.` …) whose dot must not be split; 6 levels for 99.9% of rows;
    level 3 contains `ZOO` (letters) alongside `Z01`.
12. **Period Name** is ISO text `YYYY-MM-DD` (= Period Start); Period End is Sunday 00:00 (Start + 6).
13. **History covers 154 weeks with 4 missing weeks** (2023-12-18, 2024-12-23, 2026-01-19, 2026-07-06); the
    window is 156 weeks back from the refresh time, not the data date; periods run 1–2 weeks past the refresh date (4 weeks past the data date).
14. **Counted hulls** in the workbook are S.033–S.038, S.040–S.042, ST02, T.120, T.121 (no S.039). **T.120 is an
    exact duplicate of ST01 and 94.7% of its rows duplicate S.040; T.121 duplicates ST02.** Best-13 capacity
    80,379.84 would be 59,861.74 without them. Keep the golden; surface it as a High finding and let the user
    edit the list (data wins over the workbook's assumption, but goldens must reproduce the workbook).
15. **Project-code variants** additionally include `038 - IMS - 12/25` (no `S.`), 20 `S.038 - IMS - …` snapshots,
    `S.040 - REV 3 - MM/YY`, `S.041-1`. `S040` without a dot never occurs in P6 data.
16. **Actual Finish can be after the data date** (1 row, 2027-02-10) and **1 Completed row has no actual dates**.
17. P6-20 (status inconsistent within task) cannot fire on these exports (status is task-level) – keep it for
    hand-edited files, expect 0. Missing Team (P6-12) likewise cannot occur (SQL filter).
18. Date cells: always numeric serials, but **number formats vary by row** (General on refresh-extended rows);
    decode by column, never by format. Blank cells may be absent from the XML.

---

## 10. Additional checks the data supports

| Proposed id | Check | Count on P6_Data / P6_History |
|---|---|---|
| H-08 | **Counted hull duplicates another project** (exact-row share ≥ [90%] in the overlap, either direction) – High when both are counted | T.120 vs S.040 (94.7%, 857,204.83 h), T.121 = ST02, ST01 = T.120 |
| H-09 | New/removed projects between two history uploads | +S.041-1 (785 rows) |
| H-10 | Rolling-window shift: first period dropped / new periods added between uploads (explains totals change) | −1 week (159 rows, 68,146.5 h), +1 week |
| H-11 | Zero-hour rows (net-zero corrections) | 777 rows |
| H-12 | Hours in periods after the refresh date (derived from the 156-week window) | Query3: periods 23 & 30 Nov after its refresh window |
| H-13 | Project Group consistency: In Scope ⇔ assignment projects | In Scope = {S.040, S.041, S.042} ✓ |
| H-14 | Capacity basis sensitivity: Recent/Best-13 with and without each counted hull | T.120 swings Best-13 by 20,518 h/week |
| P6-22 | Actual Start/Finish missing on Completed | 1 row |
| P6-23 | Early/Late/Float blank on open assignments | 3 rows |
| P6-24 | Activity-name bracket department ≠ Department column | 92 rows [69] |
| P6-25 | Department blank | 5 rows |
| P6-26 | Late Finish/float shift between two uploads with the same data date (constraint changes) | 1,543 rows, +38 d |
| P6-27 | Renamed activities between uploads (same taskrsrc_id, new name) | 1,072 |
| P6-28 | Status regression or progress without data-date change (X-04 refinement) | 73 IP→C, data date unchanged |
| P6-29 | Non-standard times of day on dates (anything other than 06:00 start/14:30 finish) – shows non-default calendars | e.g. 10:48 on 135 starts |
| P6-30 | Resource ID is not a team code (300, 310, 720, 6x0) | 54 rows on 6x0, 4 rows on 300/310/720 |
| P6-31 | Zero-budget, zero-actual, zero-remaining placeholder assignments | 1,512 rows |
| X-06 | Assignment Actual (per team, S.040–42) vs cumulative history (In Scope rows) | inputs ready: both carry Team as text |

---

## 11. Notes for the parser / data model
- Header-name mapping, case-sensitive exact headers as listed in §2.1; detect assignments by the presence of
  `taskrsrc_id` + `Remaining Hrs`, history by `Period Start` + `Activities Worked`.
- Keep Team, Department, Resource ID, Location, Role, Project, Activity ID as strings. Never coerce `"6100"` or the
  numeric-looking Activity ID to numbers.
- Dates: serial → JS date via epoch 1899-12-30 UTC; keep fractions (times). `isOverdue` per spec (Remaining
  Start ≤ data date + 1 day) must compare **calendar days** (floor of the serial): Remaining Start is 46342.25
  (06:00), so a raw serial compare against 46342 flags 0 rows; the day compare flags 3,581.
- WBS levels: project prefix + dot-split of the remainder.
- History: `fact_history.isAfterDataDate` = Period Start > data date (4 periods); `isCopy` from §6; add
  `duplicateOf` from H-04b/H-08.
