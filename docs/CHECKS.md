# Check catalogue

The complete, built-in check library (spec §8, extended with every check Phase 0 research found in the data).
Checks run automatically in the worker on every upload; every threshold is editable and saved in a threshold
profile (`checkProfile` definition). No AI: every finding is produced by the named rule and thresholds below.
Contracts: `CheckDefinition`, `CheckResult`, `Finding`, `ThresholdProfile`, `Insight`, `CHECK_IDS`
(`packages/contracts/src/checks/`). The id list in this file is test-enforced against `CHECK_IDS`.

**102 checks**: PVA-01…38 (Planned vs Actual / PSR), P6-01…31 (P6 assignments), H-01…14 (P6 history),
RB-01…12 (rebalancing data checks), X-01…07 (cross-dataset). Insight templates are in §7, the Bottlenecks
cause texts in §8.

## 0. Conventions

* **Severity**: `info`, `review`, `high` (+ `ok` for RB checks and summaries). Severity rules are evaluated
  top-down; thresholds are written `{key}` with defaults in brackets in the threshold list.
* **Empty scope** → status `not-enough-data` with the reason ("no workstream with worked hours in the current
  filter"), never an error. The reason is also in `CheckResult.notRunReason`. The app shows these checks as
  **Not run** (grey, with the reason and the dataset kinds the check needs), never as OK, and counts them apart
  ("Checks run: N of 102").
* **Datasets**: `pva` = `pva-workbook`, `psr` = `psr-raw` (or the PSR inside a PvA workbook), `asg` =
  `p6-assignments` (Query2/P6_Data, also inside a rebalancing workbook), `hist` = `p6-history`, `rb` =
  `rebalancing-workbook` Inputs.
* **Pair / slot** (PvA): one S-code × week value pair. "Nonzero (active) pair" = Planned ≠ 0 **or** Actual ≠ 0
  (numeric) – the workbook's definition, not "both present".
* **Slot mode** (PvA checks that address weeks; profile key `slotMode`, shared): `workbook` (**default**) = the
  block's column position (D = 1 … BC = 52), exactly what the `610-690 Review` formulas do – reproduces every
  workbook value; `report-index` = the header label `Week N` (correct calendar mapping; on 610/620 reports 42–43
  are then missing and are back-filled from the PSR Code rows of the same workbook when present). The header
  trap itself is always reported (PVA-14, PVA-27). See ASSUMPTIONS 9–10.
* **Spike weeks** default `[14, 36]` (slots/reports W14 and W36), editable list.
* **Expected result** = what the check returns on the real sample files with default thresholds (from
  `docs/research/golden/*.json`); "no golden" means Phase 0 did not compute it – the checks stream adds a golden
  value from the real data or, without it, a synthetic-fixture test only.
* **Show me** = built-in chart preset opened with the finding's filter pinned. Preset ids used below:
  `pva.shadedGap.weekly`, `pva.shadedGap.cumulative`, `pva.ratio.byWorkstream` (bars with Under/On/Over bands),
  `pva.ratio.heatmap` (team × week), `pva.spikeWeeks` (weekly Planned columns with W14/W36 reference bands),
  `pva.zeroPlanned` (weekly Actual columns, zero-Planned weeks highlighted), `pva.pairs.register` (table),
  `pva.streak` (Actual − Planned bars with streak shading), `pva.control` (control chart, mean ± kσ),
  `pva.trend.rolling` (rolling-ratio line), `pva.coverage.heatmap` (hull × report week presence),
  `psr.rollup.table`, `psr.periodVsCumulative`, `psr.calendar.table`, `quality.register` (generic finding
  table with "Show source"), `p6.growth.bar`, `p6.gantt`, `p6.firstWeek.histogram`, `p6.float.histogram`,
  `p6.slippage.histogram`, `p6.table`, `p6.rateNeeded.bars`, `hist.weekly.line`, `hist.byProject.stacked`,
  `hist.duplicates.table`, `rb.capacity.history`, `rb.results.columns`, `x.compare.dumbbell`, `x.diff.table`,
  `x.reconcile.table` (row-by-row diff of two P6 sources: A value, B value, delta).
  Every id is defined in `apps/web/src/checks/showMePresets.ts` (table, fields, chart type; the finding's filter and
  check are applied); `showMePresets.test.ts` proves each resolves on the synthetic fixtures, and an unknown id shows
  a notice instead of another chart.

---

## 1. Planned vs Actual / PSR checks (PVA)

#### PVA-01 Planned/Worked ratio bands
* **Datasets**: pva (or psr)
* **Logic**: ratio = Σ Planned ÷ Σ Worked (numeric cells, negatives kept) by workstream, team sheet, hull, week
  and rolling window (`rollingWeeks`); `n/a` when Σ Worked = 0. Band: Under `< {under}`, On plan
  `{under} … {over}`, Over `> {over}`. Note the direction: ratio > 1 = more hours credited than worked.
* **Thresholds**: `under` 0.85 ratio [0–5]; `over` 1.15 ratio [0–5]; `rollingWeeks` 4 weeks [1–26].
* **Severity**: info for every Under/Over entity (informational banding; quality judgements are PVA-11).
* **Expected**: overall 1.2258 (2,062,590 / 1,682,592); sheet 610 1.3497. Workstreams with Worked > 0 (54):
  Under 5 (641, 669, 681, 693, 697), On plan 22, Over 27; 8 have Worked = 0 (`n/a`).
* **Show me**: `pva.ratio.byWorkstream`.

#### PVA-02 Worked − Planned gap and sign changes
* **Datasets**: pva / psr
* **Logic**: gap = Worked − Planned per week and cumulative; for each entity the number of weeks since the
  cumulative gap last changed sign, and the current cumulative gap.
* **Thresholds**: `minWeeksSameSign` 8 weeks [1–52] (report when the sign has held at least this long).
* **Severity**: info.
* **Expected**: overall W−P −379,998 h; 610 −80,703; 640 +14,714; 680 +14,488 (only sheets with Worked > Planned:
  640, 680). Sign-change weeks: no golden.
* **Show me**: `pva.shadedGap.cumulative`.

#### PVA-03 Worked hours at zero Planned
* **Datasets**: pva
* **Logic**: share = Σ Actual in slots where Planned is numeric 0 (not blank) **and** Actual > 0, ÷ total Worked
  (incl. negatives); 0 when Worked ≤ 0. Per workstream, sheet (pooled Σ numerators ÷ Σ Worked) and S-code.
* **Thresholds**: `review` 0.05 fraction; `high` 0.20 fraction.
* **Severity**: high `share > {high}`; review `share > {review}`.
* **Expected**: 30 workstreams > 5 %, 9 > 20 % (655 97.23 %, 664, 665, 669, 676, 681, 682, 693, 696). Sheet 610
  7.47 % on current cells (workbook hard-coded 7.52 % = W1–43 snapshot); 680 45.41 % (46.91 %).
* **Show me**: `pva.zeroPlanned`.

#### PVA-04 Spike concentration
* **Datasets**: pva
* **Logic**: (a) spike share = Σ Planned in the configured spike weeks ÷ Σ Planned (0 when Planned ≤ 0); (b)
  automatic spike detection on the weekly Planned totals of the scope: a week is a spike when it is
  > `{medianMultiple}` × the median nonzero week **or** holds > `{weekShare}` of the scope total.
* **Thresholds**: `spikeWeeks` [14, 36] week-list; `high` 0.50 fraction; `good` 0.25 fraction (used by PVA-11);
  `medianMultiple` 5 multiple; `weekShare` 0.20 fraction.
* **Severity**: high `spike share > {high}`; review `spike share > {good}`; info for each auto-detected spike week.
* **Expected**: W14+W36 = 673,566 of 2,062,590 = **32.66 %** of all Planned (slot 14 447,518 = 21.7 %, slot 36
  226,048 = 11.0 %; both auto-detected). Workstreams > 50 %: 12 (615, 616, 618, 655, 657, 659, 661, 664, 665,
  676, 682, 692); > 25 %: 31. Sheet 610 45.19 %.
* **Show me**: `pva.spikeWeeks`.

#### PVA-05 Timing sensitivity excluding spike weeks
* **Datasets**: pva
* **Logic**: ratio excluding spike weeks = (Σ P − Σ P[spike]) ÷ (Σ W − Σ W[spike]); always labelled "timing
  sensitivity, not adjusted performance".
* **Thresholds**: `spikeWeeks` (shared with PVA-04).
* **Severity**: info.
* **Expected**: (2,062,590 − 673,566) ÷ (1,682,592 − 64,416) = **0.8584 (85.8 %)**; workbook text "W14+W36
  account for 32.7% of Planned hours. Excluding those weeks, Planned/worked is 85.8% (timing sensitivity only,
  not adjusted performance)."
* **Show me**: `pva.spikeWeeks`.

#### PVA-06 Negative pairs register
* **Datasets**: pva
* **Logic**: every slot with Planned < 0 or Actual < 0; class **two-sided reversal** (both negative) or
  **one-sided adjustment** (one negative). Register columns: sheet, workstream, S-code, slot, Planned, Actual,
  cell range (`610!G37:G38`), class, "Validate reversal / correction; not automatically an error."
* **Thresholds**: none.
* **Severity**: review (each pair).
* **Expected**: **54 pairs** (= workbook register H109:P162, identical rows): 7 two-sided, 47 one-sided (37
  Planned-only, 10 Actual-only); by sheet 640 16, 630 11, 610 9, 670 6, 650 4, 660 3, 690 3, 680 2. None lies on a
  trapped slot.
* **Show me**: `pva.pairs.register`.

#### PVA-07 One-sided blanks
* **Datasets**: pva
* **Logic**: slot where exactly one of Planned/Actual is blank, between the first and last slot where either is
  non-blank (leading/trailing both-blank slots excluded). Sheet 700 (no Actuals by design) is excluded – see PVA-17.
* **Thresholds**: none.
* **Severity**: high (feeds PVA-11).
* **Expected**: 0 (16,120 pair slots audited, 11,065 non-blank).
* **Show me**: `pva.pairs.register`.

#### PVA-08 Internal gaps
* **Datasets**: pva
* **Logic**: slot where both are blank between the first and last non-blank slot of the S-code row.
* **Thresholds**: `slotMode` (shared).
* **Severity**: high (feeds PVA-11).
* **Expected**: 0 in `workbook` slot mode; **88** in `report-index` mode without PSR back-fill (610/620 reports
  42–43 in 11 workstreams); 0 with the back-fill.
* **Show me**: `pva.coverage.heatmap`.

#### PVA-09 Non-numeric entries
* **Datasets**: pva
* **Logic**: non-blank, non-number values (`#N/A`, `#VALUE!`, other errors, text) inside S-code Planned/Actual
  slots; separately count `#N/A` in total rows used to suppress future periods (not a defect).
* **Thresholds**: none.
* **Severity**: high for slot entries; info for the suppression count.
* **Expected**: 0 in S-code slots. `#N/A` in totals: 610 140, 620 70, 630 140, 640 154, 650 240, 660 226, 670 226,
  680 156, 690 136, 700 1,755. The only `#VALUE!` cells are the 9 dashboard KPIs (PVA-32).
* **Show me**: `quality.register`.

#### PVA-10 Active pairs
* **Datasets**: pva
* **Logic**: count of nonzero pairs (Planned ≠ 0 or Actual ≠ 0) per workstream / S-code.
* **Thresholds**: `minActivePairs` 10 count.
* **Severity**: review when `0 < active < {minActivePairs}` (Insufficient in PVA-11).
* **Expected**: workbook Σ 2,782 (W1–43 snapshot), 2,884 on all weeks. Below 10 with activity: 631 (7), 657 (1),
  659 (1), 669 (1), 699 (4); 612 = 94.
* **Show me**: `pva.pairs.register`.

#### PVA-11 Data-confidence rating
* **Datasets**: pva
* **Logic** (per workstream = sub-team block on sheets 610…690; first match wins – identical to the workbook's
  hidden Review J9:J11):
  1. **No evidence** – every slot blank, or no nonzero value ("all recorded hours are zero").
  2. **Not comparable** – code in `{notComparableTeams}` (indirect "as reported").
  3. **Insufficient** – active pairs < `{minActivePairs}` **or** Worked ≤ 0.
  4. **High review** – zero-Planned worked share > `{zeroPlannedHigh}` **or** spike share > `{spikeHigh}` **or**
     any one-sided blank, internal gap or non-numeric slot.
  5. **Good** – negative pairs = 0 **and** zero-Planned share ≤ `{zeroPlannedGood}` **and** spike share ≤
     `{spikeGood}` (active ≥ 10, Worked > 0 and no audit defect already hold).
  6. **Review** – everything else.
  Strict `>` for High review, `≤` for Good. Colours: Good green, Review amber, High review red, Insufficient /
  No evidence grey, Not comparable blue (`DATA_CONFIDENCE_COLOURS`).
* **Thresholds**: `notComparableTeams` ['693','697'] code-list; `minActivePairs` 10; `zeroPlannedHigh` 0.20;
  `spikeHigh` 0.50; `zeroPlannedGood` 0.05; `spikeGood` 0.25; `spikeWeeks` [14, 36]; `slotMode` workbook.
* **Severity**: high for High review; review for Review and Insufficient; info for No evidence / Not comparable;
  Good produces no finding.
* **Expected**: **all 62 ratings reproduce** (both vintages): Review 35, High review 12 (615, 616, 618, 655,
  661, 664, 665, 676, 681, 682, 692, 696), Good 2 (619, 642), No evidence 6 (621, 652, 658, 668, 674, 683),
  Insufficient 5 (631, 657, 659, 669, 699), Not comparable 2 (693, 697). Spec spot checks: 612 Review (47,187 /
  38,470, 4.20 %, 26.64 %, 0 neg, 94 active), 655 High review (97.23 % / 98.62 %). In `report-index` mode
  without PSR back-fill 7 ratings would flip to High review (612, 613, 614, 617, 619, 623, 624) because of the
  missing reports 42–43 – which is why `workbook` is the default and the gap is reported by PVA-27 instead.
  The S-code "Review status" column of the workbook (G29:G33) is an analyst judgement, not this rule.
* **Show me**: `pva.ratio.byWorkstream` coloured by rating.

#### PVA-12 Recent window vs YTD
* **Datasets**: pva
* **Logic**: recent ratio = Σ P ÷ Σ W over the recent window; flag when YTD ratio ≥ `{ytdMin}` and recent <
  `{recentLow}` ("batch postings may mask recent shortfalls"). Window modes (`recentMode`):
  `fixed-slots` (**default**, workbook-compatible: column positions `{recentFrom}`…`{recentTo}` = 40–43 =
  Review columns AQ:AT), `report-index` (reports `{recentFrom}`…`{recentTo}`), `last-n-reported` (the last
  `{recentN}` report weeks with data in scope).
* **Thresholds**: `recentMode` fixed-slots (options fixed-slots / report-index / last-n-reported); `recentFrom`
  40; `recentTo` 43; `recentN` 4 weeks; `recentLow` 0.9 ratio; `ytdMin` 1.0 ratio.
* **Severity**: review.
* **Expected**: overall recent **0.8767** (160,898 / 183,535) in fixed-slots mode; 0.8810 (144,588 / 164,116) by
  report index 40–43; **1.0046** (152,315 / 151,612) for the last 4 reported weeks (42–45). The discrepancy exists
  because on 610/620 slots 42–43 hold reports 44–45. Fixed-slot findings: 25 workstreams (612, 613, 614, 615, 616,
  618, 634, 635, 637, 642, 644, 645, 646, 648, 662, 663, 664, 665, 667, 671, 672, 673, 677, 678, 679); 610 sheet
  0.6710.
* **Show me**: `pva.trend.rolling`.

#### PVA-13 Streak of weeks with Actual > Planned
* **Datasets**: pva
* **Logic**: rebuilds the broken `Weeks actual > planned` KPI (`BH9`/`BJ9`): from the ALL TABLES rows recomputed
  from the blocks, weeks where Actual is numeric and Actual > Planned (`#N/A` → 0): count, longest streak,
  current streak.
* **Thresholds**: `minStreak` 6 weeks.
* **Severity**: info; review when the current streak ≥ `{minStreak}`.
* **Expected**: 610 32 of 43 weeks (longest 8, current 7); 620 30/43 (7, 0); 630 20/45 (4, 0); 640 36/45 (18, 0);
  650 31/45 (9, 0); 660 31/45 (13, 3); 670 25/45 (13, 1); 680 37/45 (13, 9); 690 32/45 (13, 0). → review: 610,
  680.
* **Show me**: `pva.streak`.

#### PVA-14 Week header label ≠ position
* **Datasets**: pva
* **Logic**: per block, header label `Week N` ≠ its column position, duplicated labels, skipped labels. The
  **label** is the report week (verified 13,797/0 vs 13,755/42 by position).
* **Thresholds**: none.
* **Severity**: high for sub-blocks whose values move week (positions ≠ labels with data); review for ALL TABLES
  headers.
* **Expected**: 13 blocks – 610: 8 sub-blocks (`AS<hr>:BA<hr>`, positions 42..50 labelled 44..52) + ALL TABLES
  (`AU128:BA128`); 620: 3 sub-blocks + ALL TABLES (`AU51:BA51`). No duplicates.
* **Show me**: `quality.register`.

#### PVA-15 Totals reconciliation
* **Datasets**: pva
* **Logic**: recompute block totals, ALL TABLES totals and cumulative rows from the S-code rows with Excel
  semantics (`#N/A` when no S-code value in the column); compare.
* **Thresholds**: `tolerance` 0.5 hours.
* **Severity**: high.
* **Expected**: 0 differences on all 10 sheets.
* **Show me**: `quality.register`.

#### PVA-16 Early stop / late start per hull
* **Datasets**: pva, psr
* **Logic**: first and last reported week per hull (and per S-code row); flag rows that stop before the last
  report week of the dataset: "closure or reporting cutoff?".
* **Thresholds**: `minWeeksBeforeEnd` 4 weeks.
* **Severity**: info.
* **Expected**: S036 rows run 1–37 (PSR S036 stops at report 37; S038 too); S042 starts at report 20.
* **Show me**: `pva.coverage.heatmap`.

#### PVA-17 Excluded from productivity comparisons
* **Datasets**: pva, psr
* **Logic**: lists Indirect, supervisor, Fixed-price and not-comparable codes that are excluded from
  productivity comparisons; fixed-price rows without Actual are flagged as **expected**.
* **Thresholds**: `notComparableTeams` (shared with PVA-11).
* **Severity**: info.
* **Expected**: sheet 700: 24 blocks, 6,240 blank Actual cells, 1,248 `#N/A` Actual totals (expected); 693, 697
  (`Weekly Indirect (as reported)`).
* **Show me**: `quality.register`.

#### PVA-18 PSR roll-up
* **Datasets**: psr
* **Logic**: per ship × report and measure (Overall Actual/Progress, Period Actual/Progress): Code rows sum to
  their Group, Groups (or Codes without group) to their Category; **Yard Total = Σ categories except FIXED PRICE
  LABOR CONTRACTS and PRODUCTION TOTAL (INDIRECT)**.
* **Thresholds**: `tolerance` 3 hours (PDF rounding).
* **Severity**: review when |diff| > `{tolerance}`; info for 1 < |diff| ≤ tolerance.
* **Expected**: Yard Total identity 264/264 for all four measures; Group ← Code 97–99 % exact (e.g. Overall
  Actual 4,698 ok / 141 ≤ 3 h / 51 > 3 h); Category ← children 95–99 % exact (Overall Actual 1,973 ok / 82 ≤ 3 /
  30 > 3).
* **Show me**: `psr.rollup.table`.

#### PVA-19 PSR period vs cumulative
* **Datasets**: psr
* **Logic**: Period Actual(w) ≈ Overall Actual(w) − Overall Actual(w−1), same for Progress, per ship × line.
* **Thresholds**: `tolerance` 1 hour.
* **Severity**: review.
* **Expected**: Progress 25,435 ok / 97 off; Actual 20,750 ok / 1,066 off (998 by > 3 h).
* **Show me**: `psr.periodVsCumulative`.

#### PVA-20 PSR Prod % and % Comp
* **Datasets**: psr
* **Logic**: recompute Prod % = Progress ÷ Actual × 100 (1 dp) for Overall and Period vs reported; % Comp
  decreasing week to week or > 100.
* **Thresholds**: `tolerance` 0.1 percent points.
* **Severity**: info (Prod % mismatches – often division by tiny actuals); review (% Comp decreasing).
* **Expected**: Overall Prod % 19,537 ok / 1,374 off; Period Prod % 6,591 ok / 2,641 off; % Comp decreases 378
  times; never > 100.
* **Show me**: `psr.periodVsCumulative`.

#### PVA-21 Report-week calendar
* **Datasets**: psr
* **Logic**: missing report indices, ISO weeks repeated, combined weeks, report dates more than
  `{maxDaysAfterSunday}` days after the period's Sunday or not on `{expectedWeekdays}`, label/date conflicts
  between the rows and the side table.
* **Thresholds**: `maxDaysAfterSunday` 5 days; `expectedWeekdays` ['Tue','Wed','Thu','Fri'] text list.
* **Severity**: high missing report; info combined week, weekday outside the list.
* **Expected**: 45 reports, none missing, no repeats, 0 conflicts; report 1 = 2025-W52 + 2026-W01 (info);
  weekdays Tue 15 / Wed 19 / Thu 10 / Fri 1, 2–5 days after Sunday → 0 weekday findings.
* **Show me**: `psr.calendar.table`.

#### PVA-22 Robust outlier weeks
* **Datasets**: pva / psr
* **Logic**: per team, modified z-score `0.6745 × (x − median) / MAD` on weekly Planned, Actual and ratio
  (MAD = 0 → skip); flag |z| > `{z}`.
* **Thresholds**: `z` 3.5 z-score; `minWeeks` 8 weeks.
* **Severity**: info; review when the outlier week holds > 20 % of the team's Planned.
* **Expected**: no golden; W14/W36 Planned are expected to dominate (see PVA-04).
* **Show me**: `pva.control`.

#### PVA-23 Deteriorating trend
* **Datasets**: pva / psr
* **Logic**: rolling `{window}`-week ratio per team; slope of consecutive windows; flag teams whose rolling
  ratio falls for `{consecutive}`+ consecutive windows.
* **Thresholds**: `window` 4 weeks; `consecutive` 3 count.
* **Severity**: review.
* **Expected**: no golden.
* **Show me**: `pva.trend.rolling`.

#### PVA-24 Sub-team vs team totals
* **Datasets**: pva
* **Logic**: Σ of the sub-team blocks equals the sheet's ALL TABLES rows (Total Planned/Actual) per column.
* **Thresholds**: `tolerance` 0.5 hours.
* **Severity**: high.
* **Expected**: 0 differences.
* **Show me**: `quality.register`.

#### PVA-25 Name drift
* **Datasets**: pva, psr (any with names)
* **Logic**: same code with more than one description across ships, report weeks or sources.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: 12 codes inside the PSR (612, 615, 641, 642, 643, 669, 699, 716, 719, 745, 747, 749 – see
  DATA_DICTIONARY §1.8); 45 codes whose team-sheet title differs from the PSR description.
* **Show me**: `quality.register`.

#### PVA-26 Teams present in one hull/source only
* **Datasets**: pva, psr
* **Logic**: codes present on team sheets but not in the PSR and vice-versa (production codes only), and codes
  present for some hulls but not others.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: team-sheet codes not in the PSR: 621, 658, 668, 674, 683, 754.
* **Show me**: `pva.coverage.heatmap`.

#### PVA-27 Report weeks missing from a team sheet
* **Datasets**: pva (with its PSR)
* **Logic** (new, research A §10): report weeks present in the PSR Code rows for a sheet's codes but absent from
  the sheet's block headers.
* **Thresholds**: none.
* **Severity**: high.
* **Expected**: 610 and 620: reports **42, 43** missing (overwritten by 44–45).
* **Show me**: `pva.coverage.heatmap`.

#### PVA-28 ALL TABLES labels disagree with sub-block labels
* **Datasets**: pva
* **Logic** (new): the ALL TABLES header label set differs from the sub-blocks' label set on the same sheet.
* **Thresholds**: none.
* **Severity**: review.
* **Expected**: 610, 620 (ALL TABLES labels positions 42/43 "Week 42/43", sub-blocks "Week 44/45"); the
  workbook's charts therefore label the same points differently.
* **Show me**: `quality.register`.

#### PVA-29 Team-sheet cells vs PSR Code rows
* **Datasets**: pva (with its PSR)
* **Logic** (new): every S-code cell joined by (report week from the label, ship, code) to the PSR Code row:
  Planned vs Period Progress, Actual vs Period Actual; also zero cells with no PSR row and codes absent from the
  PSR.
* **Thresholds**: `tolerance` 0.5 hours.
* **Severity**: high mismatch; info zero-without-PSR-row.
* **Expected**: 0 mismatches by label (13,797 / 10,859 matches); 230 Planned / 206 Actual zero cells with no PSR
  row (621 positions 1–43; W44–45 zeros of 642 S037, 658, 668, 674, 683, 745 S040–42, 754, 755 S037, 756);
  6 codes absent from the PSR.
* **Show me**: `quality.register`.

#### PVA-30 Hard-coded totals
* **Datasets**: pva
* **Logic** (new): total cells holding a value where the block pattern expects a formula.
* **Thresholds**: none.
* **Severity**: info (they reconcile – PVA-15).
* **Expected**: the two latest week columns of every block (`AS/AT` on 610/620, `AU/AV` on 630…700) and the 621
  block total rows `620!D15:AT16` (94 cells on 620).
* **Show me**: `quality.register`.

#### PVA-31 Uncached or stale formula values
* **Datasets**: pva
* **Logic** (new): formula cells without a cached value, and cached values that disagree with recomputation
  (the app always recomputes; this explains differences with what Excel shows before recalculation).
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: Project Cumulative sheets: 520 uncached P/A cells each on 630, 640, 650, 660, 670, 690; 40 on
  610/620; 90 on 680; stale helper cells 267–561 per sheet.
* **Show me**: `quality.register`.

#### PVA-32 Dashboard KPI errors and stale labels
* **Datasets**: pva
* **Logic** (new): error values in team-sheet dashboard KPIs and "Latest week with data" labels that disagree
  with the last report week present.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: 9 `#VALUE!` (`BH9` on 610/620, `BJ9` on 630–690); 610/620 "Latest week" = `Week 43` while data
  runs to report 45.
* **Show me**: `quality.register`.

#### PVA-33 Chart reference audit
* **Datasets**: pva (chart inventory read from `xl/drawings` → `xl/charts/chartN.xml`: sheet, anchor, title,
  groups, series references; no cached values)
* **Logic** (new): series plotting a team-sheet row outside every block or not one of its block's total rows,
  categories not taken from the block's header row (`chart-ref`); titles naming a code different from the
  plotted block (`chart-title`); team-sheet charts plotting another team's sheet (`chart-sheet`); charts placed in
  another team's dashboard band (`chart-band`, band = nearest column-A label above the anchor); series without
  names (`chart-unnamed`); category labels taken from trapped headers (`chart-trapped`). One finding per chart and
  issue.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: 237 charts; TEMP Dashboard chart175/176 (640 ALL TABLES charts in the 630 band); 36 charts with
  unnamed series (35 K4 charts on 630–690 + the 700 weekly chart, research A §8.2); 30 charts labelled from the
  trapped 610/620 headers (15 on the sheets, 15 TEMP copies); no `chart-ref` / `chart-title` / `chart-sheet`.
* **Show me**: `quality.register`.

#### PVA-34 Recovered (derived) PSR rows
* **Datasets**: psr
* **Logic** (new): rows with `Derived = Yes` ("recovered as All Ships minus other ships") and their comment cells.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: 10 rows (sheet rows 18004, 19809, 20712, 21615, 22518, 22519, 29705, 30392, 31079, 31766);
  comments at `640!AP116:AS116`, `700!AE233:AH233`, `700!AC261`, `700!AH261`.
* **Show me**: `quality.register`.

#### PVA-35 Hull coverage in the PSR
* **Datasets**: psr
* **Logic** (new): per ship, the report weeks with a page; sporadic coverage (gaps), late start, early stop.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: S035 reports 1 and 16 only; S036, S038 stop at 37; S042 from 20; `ALL` from 19.
* **Show me**: `pva.coverage.heatmap`.

#### PVA-36 Duplicate PSR keys
* **Datasets**: psr
* **Logic** (new): more than one row per (report, ship, level, code).
* **Thresholds**: none.
* **Severity**: review.
* **Expected**: code 699 twice per (report, ship) in reports 26–27 for all 7 ship values (Direct "T&M Turnkey
  Scope" + Indirect "Accuracy control").
* **Show me**: `quality.register`.

#### PVA-37 Zero-filled versus blank
* **Datasets**: pva (with its PSR)
* **Logic** (new): blocks or S-code rows holding zeros where the PSR has no row (zeros pasted where "not
  reported" would be blank).
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: 621 zero-filled from position 1 with no PSR rows; 658, 668, 674, 683 (and 754, 755 S037, 756, 745
  S040–42) zeros only at positions 44–45.
* **Show me**: `pva.coverage.heatmap`.

#### PVA-38 Review sheet vintage
* **Datasets**: pva (reads the hidden `610-690 Review`)
* **Logic** (new): compare the Review's hard-coded columns (ratings, active/negative pairs, sheet 0-Planned %,
  active teams, rationale texts) with the live recomputation; report the vintage ("source rows end at W43" while
  the sheets run to report 45) and every differing value.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: hard-coded columns = W1–43 snapshot (with 610/620 reports 42–43 back-filled); e.g. 610 0-Planned
  7.52 % (snapshot) vs 7.47 % (live), active pairs 2,782 vs 2,884, 641 rationale "3 %" vs live 6.25 %; ratings
  identical on both vintages.
* **Show me**: `quality.register`.

---

## 2. P6 assignment checks (P6) – Query2 / P6_Data

Expected values are for **P6_Data** (data date 46341 = 15 Nov 2026, plan start 46342); Query2 in brackets where
different. Hours tolerance 0.005 h.

#### P6-01 Growth vs budget
* **Datasets**: asg
* **Logic**: EAC = Actual + Remaining vs Budget per assignment, team, family, hull; growth = EAC ÷ Budget − 1
  (Budget > 0); report EAC and VAC = Budget − EAC; also the share of rows with A + R ≠ B.
* **Thresholds**: `growthHigh` 0.15 fraction (Bottlenecks "≥ 15 % over budget" rule); `minBudget` 0 hours.
* **Severity**: review when growth ≥ `{growthHigh}`; high for a team/family with pooled growth ≥ `{growthHigh}`
  and ≥ 5,000 budget hours.
* **Expected**: A + R ≠ B on 8,137 rows (43.8 %) [8,160]; over 4,471 rows (+536,310.38 h), under 3,666
  (−306,679.27 h); growth ≥ 15 %: 3,086 rows, B 542,402.16, EAC 982,164.26, VAC −439,762.10 [3,174]. By hull
  S.040 +12.13 %, S.041 +3.09 %, S.042 −0.02 %; by family 60 +24.9 %, 61 +16.3 %, 68 +15.3 %, 75 +18.0 % (≥ 15 %),
  71 −22.6 %. Historical overrun (completed 600s excl. 607/655) 16.5166 %.
* **Show me**: `p6.growth.bar`.

#### P6-02 Completed with Remaining > 0
* **Datasets**: asg · **Logic**: Status = Completed and Remaining > tolerance. · **Thresholds**: none.
* **Severity**: high. · **Expected**: 0. · **Show me**: `p6.table`.

#### P6-03 Not Started with actuals
* **Datasets**: asg · **Logic**: Status = Not Started and (Actual > 0 or Actual Start set). · **Thresholds**: none.
* **Severity**: high. · **Expected**: 0. · **Show me**: `p6.table`.

#### P6-04 Unbudgeted work
* **Datasets**: asg
* **Logic**: Budget = 0 and (Actual > 0 or Remaining > 0).
* **Thresholds**: none.
* **Severity**: review (hours-weighted info below 100 h).
* **Expected**: **269 rows, A 73,255.75 h, R 3,749.80 h** [270; 73,409.25; 4,109.49]; all 269 have A > 0, 59 also
  R > 0 (of 1,781 zero-budget rows, 1,512 are all-zero placeholders – P6-31).
* **Show me**: `p6.table`.

#### P6-05 In Progress with zero Remaining
* **Datasets**: asg · **Logic**: Status = In Progress and Remaining = 0. · **Thresholds**: none.
* **Severity**: review. · **Expected**: 41 rows (B 9,515, A 2,422.75) [43]. · **Show me**: `p6.table`.

#### P6-06 Remaining hours with zero remaining duration
* **Datasets**: asg
* **Logic**: Remaining > 0 and Remaining Start = Remaining Finish (exact serial); also report the same-calendar-day
  variant.
* **Thresholds**: none.
* **Severity**: review.
* **Expected**: 795 rows, R 267,874.39 h [812]; same calendar day 1,640 rows / 290,007.04 h.
* **Show me**: `p6.gantt`.

#### P6-07 Overdue work stacked on the data date
* **Datasets**: asg
* **Logic**: workbook definition – share of 600s remaining hours on the modelled hulls whose **Remaining Finish <
  plan start + 7 days** (whole remaining window in the first week), overall and per team. Also reports
  P6-07b: assignments starting exactly on the first day after the data date (`isOverdue`, calendar-day compare)
  split by status.
* **Thresholds**: `info` 0.05 fraction; `review` 0.15 fraction.
* **Severity**: review `share > {review}`; info `share > {info}`.
* **Expected**: **6.885 %** (148,982.23 of 2,163,851.39 h) [8.019 %] → info. Per team: review 612, 613, 615, 618,
  619, 634, 655, 656, 661, 662, 667; info 616, 617, 624, 632, 638, 653, 654, 663, 664, 677 (of 58 teams with
  remaining). P6-07b: 3,581 rows start 16 Nov 06:00 [3,635] – In Progress 848 of 853 (99.4 %), Not Started 2,733 of
  9,690 (28.2 %; 588,643.36 h).
* **Show me**: `p6.firstWeek.histogram`.

#### P6-08 Remaining Finish after the milestone month
* **Datasets**: asg (+ scenario milestones)
* **Logic**: 600s rows with Remaining > 0 whose Remaining Finish is after the end of the hull's milestone month.
* **Thresholds**: milestones from the active scenario (defaults S.040 Mar-2027, S.041 Sep-2027, S.042 Feb-2028).
* **Severity**: review.
* **Expected**: S.040 38 rows / 105,595.95 h (latest RF 2028-06-02); S.041 4 rows / 3,165 h; S.042 0 [S.040
  105,746.18; S.041 3,665].
* **Show me**: `p6.gantt`.

#### P6-09 Hours on zero or negative float
* **Datasets**: asg
* **Logic**: Remaining hours on rows with Total Float ≤ 0; share per team; hours-weighted average float in
  weeks (÷ 40).
* **Thresholds**: `teamShare` 0.30 fraction.
* **Severity**: review for teams with share ≥ `{teamShare}`.
* **Expected**: 32 rows, 180,086.20 h (7.26 % of remaining; negative 31 rows / 179,967.20 h); weighted float 33.21
  weeks [32.36]; teams ≥ 30 %: 600, 614, 631, 665, 6900, 693, 697, 699; 1 row with R > 0 and blank float.
* **Show me**: `p6.float.histogram`.

#### P6-10 Actual dates vs the data date
* **Datasets**: asg
* **Logic**: Actual Start/Finish after the data date; Actual Finish without Actual Start; Actual Start after
  Actual Finish.
* **Thresholds**: none.
* **Severity**: high.
* **Expected**: Actual Finish after the data date 1 row (2027-02-10); others 0.
* **Show me**: `p6.table`.

#### P6-11 Finish before start
* **Datasets**: asg · **Logic**: Planned, Remaining or Early finish < its start (calendar days). · **Thresholds**: none.
* **Severity**: high. · **Expected**: 0 [Query2: remaining 2; 1 RF before the plan start]. · **Show me**: `p6.gantt`.

#### P6-12 Missing or non-600s team
* **Datasets**: asg
* **Logic**: Team blank; Team not starting with `6` (excluded from the 600s model – show the hours excluded).
* **Thresholds**: none.
* **Severity**: high missing; info non-600s.
* **Expected**: missing 0 (impossible by the SQL filter); non-600s 2,145 rows, B 441,313 / A 59,503.75 / R
  315,067.50 (all 7xx); 4-digit teams 35 rows.
* **Show me**: `p6.table`.

#### P6-13 Team vs Resource / Department mismatch
* **Datasets**: asg
* **Logic**: (a) Team ≠ Resource ID (info); (b) Department ≠ expected department (60x → P600; 6[1-9]x → 6[1-9]00;
  6x00 → itself; 7xx → 7100) or blank.
* **Thresholds**: none.
* **Severity**: info (a); review (b).
* **Expected**: (a) 300 rows, B 136,329.75 / A 41,865.75 / R 67,596.64 [284] – supervisor resource 54 rows, same
  family 88, other family 158 (e.g. Team 618 with 661/662/663/667: 79 rows); (b) **16 rows** (607→6600 ×2,
  607→6700 ×1, 607→7100 ×2, 615→6600, 618→6600 ×2, 662→6100, 667→6100, 669→7100 A 1,616, blank ×5). 607 under
  P600 is not a mismatch.
* **Show me**: `p6.table`.

#### P6-14 Duplicates
* **Datasets**: asg · **Logic**: duplicate `taskrsrc_id`; same task with the same resource twice.
* **Thresholds**: none. · **Severity**: high.
* **Expected**: 0 / 0 (244 tasks have several assignments with different resources; 3 Activity IDs reused across
  projects, 0 within one). · **Show me**: `p6.table`.

#### P6-15 Data date differs between projects
* **Datasets**: asg · **Logic**: more than one distinct Data Date in one upload. · **Thresholds**: none.
* **Severity**: review. · **Expected**: 0 (all 46341, both pulls). · **Show me**: `p6.table`.

#### P6-16 Calendar hours/week ≠ standard
* **Datasets**: asg · **Logic**: Calendar Hrs/Week ≠ `{standard}`. · **Thresholds**: `standard` 40 hours/week.
* **Severity**: info. · **Expected**: 61 rows (all team 671, 48 h), B 92,236 / A 102,791.5 / R 1,758.
* **Show me**: `p6.table`.

#### P6-17 Back-charge codes
* **Datasets**: asg
* **Logic**: share of budget/actual/remaining on back-charge codes and their effect on the historical overrun.
* **Thresholds**: `backChargeTeams` ['607','655'] code-list.
* **Severity**: info.
* **Expected**: 56 rows: B 1,509 / **A 35,552** / R 552.16 (0.04 % of budget, 1.78 % of actual); excluding them
  moves the historical overrun from 18.86 % to 16.52 %.
* **Show me**: `p6.growth.bar`.

#### P6-18 Slippage
* **Datasets**: asg
* **Logic**: floor(Remaining Finish) − floor(Planned Finish) in days for rows with Remaining > 0, aggregated by
  team and WBS (hours-weighted mean).
* **Thresholds**: `lateDays` 0.5 days; `reviewDays` 30 days (team hours-weighted mean).
* **Severity**: info; review when a team's weighted mean > `{reviewDays}`.
* **Expected**: 9,165 rows: 759 later, 47 earlier; median 0; hours-weighted mean +3.54 d; max +608 d, min −77 d
  [829 later; +3.93 d].
* **Show me**: `p6.slippage.histogram`.

#### P6-19 Largest assignments and longest durations
* **Datasets**: asg
* **Logic**: rows in the top `{topShare}` of remaining hours, and remaining durations above the p99.
* **Thresholds**: `topShare` 0.01 fraction.
* **Severity**: info.
* **Expected**: threshold 2,525.67 h; 92 rows hold 582,372.33 h (23.5 % of remaining); max 40,467.18; remaining
  duration p99 136.35 d, max 444.35 d.
* **Show me**: `p6.table`.

#### P6-20 Status inconsistent within a task
* **Datasets**: asg · **Logic**: assignments of one task with different Status. · **Thresholds**: none.
* **Severity**: high. · **Expected**: 0 (status is task-level in the SQL; kept for hand-edited files).
* **Show me**: `p6.table`.

#### P6-21 Rate needed vs recent rate
* **Datasets**: asg + hist
* **Logic**: per team (600s, modelled hulls) need = remaining ÷ max(1, weeks from plan start to the team's latest
  Remaining Finish); recent = counted-hull history with Period Start > HistEnd − 182 days ÷ 26 (HistEnd = latest
  history period). Flag need > recent and need > `{multiple}` × recent; teams without recent history.
* **Thresholds**: `multiple` 1.5 multiple; `recentWeeks` 26 weeks.
* **Severity**: review need > recent; high need > multiple × recent or no recent history.
* **Expected**: 58 teams; need > recent 41; need > 1.5 × recent 32; no recent history: 600, 6100, 611, 631, 6900,
  699 (window ending at the data date instead of HistEnd 2026-12-07: 37 teams).
* **Show me**: `p6.rateNeeded.bars`.

#### P6-22 Completed without actual dates
* **Datasets**: asg · **Logic** (new, B §10): Status = Completed with Actual Start or Actual Finish blank.
* **Thresholds**: none. · **Severity**: review. · **Expected**: 1 row [0]. · **Show me**: `p6.table`.

#### P6-23 Open assignments without early/late dates or float
* **Datasets**: asg · **Logic** (new): Status ≠ Completed and Early/Late dates or Total Float blank.
* **Thresholds**: none. · **Severity**: review. · **Expected**: 3 rows (Not Started) [0]. · **Show me**: `p6.table`.

#### P6-24 Activity-name bracket code ≠ Department
* **Datasets**: asg · **Logic** (new): `[code]` at the end of the activity name differs from the Department column
  (supplementary consistency check, never a source).
* **Thresholds**: none. · **Severity**: info. · **Expected**: 92 rows [69]. · **Show me**: `p6.table`.

#### P6-25 Department blank
* **Datasets**: asg · **Logic** (new): Department column blank. · **Thresholds**: none.
* **Severity**: review. · **Expected**: 5 rows (teams 616, 618, 619, 662, 663). · **Show me**: `p6.table`.

#### P6-26 Late Finish / float shift between uploads
* **Datasets**: asg × 2 (same data date)
* **Logic** (new): per `taskrsrc_id`, Late Finish and Total Float changes between two pulls with the same data
  date (constraint changes).
* **Thresholds**: `minDays` 7 days.
* **Severity**: info.
* **Expected**: Query2 → P6_Data: Late Finish 1,543 rows (median +38 d; S.040 project end 25 Apr → 2 Jun 2028),
  Total Float 1,570 rows (median +216 h).
* **Show me**: `x.diff.table`.

#### P6-27 Renamed activities between uploads
* **Datasets**: asg × 2 · **Logic** (new): same `taskrsrc_id`, different Activity Name. · **Thresholds**: none.
* **Severity**: info. · **Expected**: 1,072 (Query2 → P6_Data). · **Show me**: `x.diff.table`.

#### P6-28 Progress without a data-date change
* **Datasets**: asg × 2
* **Logic** (new, refines X-04): status changes or progress (actual/remaining) between two pulls whose data
  dates are equal; status regressions (Completed → In Progress → Not Started).
* **Thresholds**: none.
* **Severity**: review (regression high).
* **Expected**: 73 In Progress → Completed with the data date unchanged (46341); 0 regressions.
* **Show me**: `x.diff.table`.

#### P6-29 Non-standard times of day
* **Datasets**: asg
* **Logic** (new): start dates not at `{startTime}` and finish dates not at `{finishTime}` (non-default
  calendars).
* **Thresholds**: `startTime` '06:00' text; `finishTime` '14:30' text.
* **Severity**: info.
* **Expected**: e.g. 10:48 on 135 starts; also 06:48, 14:18, 09:12, 10:00, 08:24, 06:05.
* **Show me**: `p6.table`.

#### P6-30 Resource ID is not a team code
* **Datasets**: asg · **Logic** (new): Resource ID is a supervisor `6x0` or a non-team code (300, 310, 720).
* **Thresholds**: none. · **Severity**: info.
* **Expected**: 54 rows on 6x0 supervisors, 4 rows on 300/310/720. · **Show me**: `p6.table`.

#### P6-31 Zero placeholder assignments
* **Datasets**: asg · **Logic** (new): Budget = Actual = Remaining = 0. · **Thresholds**: none.
* **Severity**: info. · **Expected**: 1,512 rows. · **Show me**: `p6.table`.

---

## 3. P6 history checks (H) – Query3 / P6_History

Expected values for **P6_History** [Query3]. HistEnd = latest Period Start (2026-12-07).

#### H-01 Negative weekly hours
* **Datasets**: hist
* **Logic**: rows with Actual Hrs < 0 (P6 corrections) – count and hours; "netted into weekly totals".
* **Thresholds**: `largeNegative` 5,000 hours.
* **Severity**: info; review when a single row < −`{largeNegative}`.
* **Expected**: **215 rows, −223,687.19 h** (min −18,413.5) [212; −222,957.99]; 600s **179 rows** (= workbook RB-11),
  −205,768.94 h; 7xx 36; counted hulls 177 / −214,446.87 h; biggest S.038 65 rows −124,729.17, S.035 21 rows
  −59,442.25. Also 777 zero-hour rows (H-11).
* **Show me**: `hist.weekly.line`.

#### H-02 Periods after the data date
* **Datasets**: hist (+ asg data date)
* **Logic**: Period Start > data date.
* **Thresholds**: none.
* **Severity**: info.
* **Expected**: **4 periods** (16, 23, 30 Nov, 7 Dec 2026), 410 rows, 271,786.00 h (600s 384 rows, 249,012.55 h)
  [3 periods, 262 rows, 172,767.75 h]. The period containing the data date is 2026-11-09.
* **Show me**: `hist.weekly.line`.

#### H-03 Calendar integrity
* **Datasets**: hist
* **Logic**: missing Mondays in the sequence; Period Start not Monday; Period End ≠ Start + 6; Period Name ≠
  Start; non-midnight times.
* **Thresholds**: none.
* **Severity**: review missing weeks; high malformed periods.
* **Expected**: 154 of 158 Mondays present – **missing 2023-12-18, 2024-12-23, 2026-01-19, 2026-07-06**; all other
  tests 0.
* **Show me**: `hist.weekly.line`.

#### H-04 Hours on hulls not counted / copies duplicating a real hull
* **Datasets**: hist (+ counted list)
* **Logic**: (a) 600s hours on projects not in the counted list with Period Start > HistEnd − 182 days (workbook
  RB-12 definition); (b) exact-duplicate detection: share of a project's rows (Period Start, Team, Actual Hrs,
  Activities Worked) that exist identically in another project.
* **Thresholds**: `recentWeeks` 26 weeks; `duplicateShare` 0.99 fraction.
* **Severity**: info (a); review (b) for copies.
* **Expected**: (a) **699,378.43 h** (S.040aa-1 209,003.57, S.041-1 490,374.86) [232,739.07, S.040aa-1 only];
  all-time 4,358,496.59 h. (b) S.041-1 100 % of S.041; 2 REV 3 snapshots 100 %; 20 of 22 IMS snapshots;
  S.038 - B4 99.59 %; S.036-2 99.39 %; S.037-JJS SIM 99.30 %; S.040aa-1 99.14 %.
* **Show me**: `hist.duplicates.table`.

#### H-05 Spike-and-reversal weeks
* **Datasets**: hist
* **Logic**: weekly series per project × team (and per team over counted hulls), missing weeks = 0; spike v >
  `{multiple}` × median of the previous 13 weeks (median > 0); reversal ≤ −0.5 × (v − median) within the next
  `{withinWeeks}` weeks.
* **Thresholds**: `multiple` 2 multiple; `withinWeeks` 2 weeks; `medianWeeks` 13 weeks.
* **Severity**: review.
* **Expected**: per project × team: 3,147 spikes, **13 events** (+35,710.65 / −35,346.82 h); per team: 1,261 spikes,
  **31 events** (+180,656.70 / −175,714.46 h) [3,164 / 13; 1,267 / 31].
* **Show me**: `hist.weekly.line`.

#### H-06 Department-level codes
* **Datasets**: hist
* **Logic**: 4-digit `6x00` team codes; verify they are not roll-ups (value = Σ family 3-digit rows of the same
  project-week) – they are added to their family, never to a team.
* **Thresholds**: none.
* **Severity**: info (high if any row equals the family sum – double counting).
* **Expected**: 8 codes, 3,181 rows, 583,138.80 h (counted hulls 2,108 rows / 378,229.65 h); 0 roll-up matches.
* **Show me**: `hist.byProject.stacked`.

#### H-07 Hours per activity outliers
* **Datasets**: hist
* **Logic**: rows with hours > 0: modified z on log(hours ÷ Activities Worked) within team (teams with ≥ 10
  rows); |z| > `{z}`.
* **Thresholds**: `z` 3.5 z-score; `minRows` 10 count.
* **Severity**: info.
* **Expected**: 26,503 rows: median 74.32 h/activity, p90 290.88, p99 1,408.25, max 7,882.48; **568 outliers** [551].
* **Show me**: `hist.weekly.line`.

#### H-08 Counted hull duplicates another hull
* **Datasets**: hist (+ counted list)
* **Logic** (new, B §10): exact-row share ≥ `{share}` in the overlap period, either direction, between two
  projects at least one of which is counted; **high when both are counted** (double counting in capacity).
* **Thresholds**: `share` 0.90 fraction.
* **Severity**: high both counted; review one counted.
* **Expected**: **T.120 vs S.040 94.68 % (857,204.83 h) – both counted → high**; T.121 = ST02 (both counted, 30.75 h
  twice) → high; ST01 = T.120 (ST01 not counted) → review. Effect: Best-13 capacity 80,379.84 → 59,861.74 without
  T.120/T.121 (workbook value kept for parity).
* **Show me**: `hist.duplicates.table`.

#### H-09 New or removed projects between history uploads
* **Datasets**: hist × 2 · **Logic** (new): projects present in one pull only. · **Thresholds**: none.
* **Severity**: info. · **Expected**: Query3 → P6_History: +S.041-1 (785 rows). · **Show me**: `x.diff.table`.

#### H-10 Rolling-window shift between uploads
* **Datasets**: hist × 2
* **Logic** (new): first periods dropped / new periods added between pulls (explains total changes).
* **Thresholds**: none. · **Severity**: info.
* **Expected**: −1 week (2023-11-27: 159 rows, 68,146.5 h), +1 week (2026-12-07). · **Show me**: `x.diff.table`.

#### H-11 Zero-hour rows
* **Datasets**: hist · **Logic** (new): Actual Hrs = 0 with Activities Worked ≥ 1 (net-zero corrections).
* **Thresholds**: none. · **Severity**: info. · **Expected**: 777 rows. · **Show me**: `hist.weekly.line`.

#### H-12 Hours in periods after the refresh date
* **Datasets**: hist
* **Logic** (new): the refresh window is derived from the 156-week rule (first period + 156 weeks); periods
  starting after it carry hours booked into future financial periods.
* **Thresholds**: `windowWeeks` 156 weeks.
* **Severity**: info.
* **Expected**: Query3 (refreshed 16–23 Nov 2026): periods 23 and 30 Nov; P6_History (23–30 Nov): 7 Dec.
* **Show me**: `hist.weekly.line`.

#### H-13 Project Group consistency
* **Datasets**: hist + asg
* **Logic** (new): `In Scope` ⇔ project is one of the assignment upload's projects.
* **Thresholds**: none. · **Severity**: review.
* **Expected**: consistent – In Scope = {S.040, S.041, S.042}. · **Show me**: `hist.byProject.stacked`.

#### H-14 Capacity-basis sensitivity
* **Datasets**: hist (+ counted list)
* **Logic** (new): Recent 26-week and Best 13-week capacity recomputed with each counted hull left out; report
  the swing per hull.
* **Thresholds**: `swing` 0.10 fraction of the basis.
* **Severity**: review when one hull swings the basis by more than `{swing}`.
* **Expected**: T.120 swings Best-13 by 20,518 h/week (80,379.84 → 59,861.74, −25.5 %) → review; Recent unchanged
  (36,461.58).
* **Show me**: `rb.capacity.history`.

---

## 4. Rebalancing data checks (RB) – the workbook's Results "Data checks" (A36:C48), verbatim

Status classes copy the workbook: text "OK" → `ok` (green), "Info – …" → `info` (amber), any other text (an
action) → `high` (red). Summary (Results B6): all OK/Info → `"OK – {nInfo} item(s) for information below"` (or
`"OK"` when nInfo = 0); else `"{12 − nOK − nInfo} check(s) need attention – see Data checks below"`. Golden:
**"OK – 3 item(s) for information below"**. "600s" = team text starts with `6`; "modelled hulls" = the scenario's
project list.

#### RB-01 P6_Data rows loaded
* **Logic**: count of numeric Remaining cells. **Status**: `IF(value>0,"OK","Refresh the P6 queries")`.
* **Expected**: 18,560 → OK. · **Show me**: `p6.table`.

#### RB-02 P6_History rows loaded
* **Logic**: count of numeric Actual Hrs cells. **Status**: `IF(value>0,"OK","Refresh the P6 queries")`.
* **Expected**: 27,495 → OK. · **Show me**: `hist.weekly.line`.

#### RB-03 Team codes stored as text
* **Logic**: the workbook inspects the first data row only (`ISTEXT(P6_Data!I2)`); the app checks every row and
  reports the count of numeric team cells. **Status**: `IF(value="Text","OK","Set the Team column to text in the query")`.
* **Expected**: Text → OK. · **Show me**: `p6.table`.

#### RB-04 Remaining 600s hours on projects not listed on Inputs
* **Logic**: Σ Remaining [600s, Project ∉ project list]. **Status**: `IF(value<1,"OK","Add the project on Inputs")`.
* **Expected**: 0 → OK. · **Show me**: `p6.table`.

#### RB-05 Remaining 600s hours in trade families not listed on Inputs
* **Logic**: Σ Remaining [600s, LEFT(team,2) ∉ family list]. **Status**: `IF(value<1,"OK","Add the family on Inputs")`.
* **Expected**: 0 → OK. · **Show me**: `p6.table`.

#### RB-06 Hours in the quarterly grid minus P6 remaining with margin
* **Logic**: Σ planned-demand grid − Σ Remaining × margin factor [600s, modelled hulls] (hours lost by the
  spreading, e.g. blank or pre-quarter dates). **Status**: `IF(ABS(value)<1,"OK","Check P6 dates")`.
* **Expected**: −6.66e-08 → OK. · **Show me**: `rb.results.columns`.

#### RB-07 Priorities 1, 2, 3 each used once
* **Logic**: each priority 1…n used exactly once (workbook D9 text). **Status**: `IF(value="OK","OK","Fix on Inputs")`;
  the app blocks the plan while it fails. On the Rebalancing page (where the priorities are levers) the status is
  shown as "Fix the priorities under Levers" with a button to the select (ASSUMPTIONS A-74).
* **Expected**: OK → OK. · **Show me**: `rb.results.columns`.

#### RB-08 Hours not scheduled within 12 quarters
* **Logic**: Σ unscheduled hours of the rebalanced plan. **Status**: `IF(value<1,"OK","Capacity too low – review Inputs")`.
* **Expected**: 0 → OK. · **Show me**: `rb.results.columns`.

#### RB-09 Share of 600s hours dated in the first week (overdue work)
* **Logic**: Σ Remaining [600s, modelled hulls, Remaining Finish < plan start + 7] ÷ Σ Remaining [600s, modelled
  hulls] (0 if the denominator is 0; **no margin**). **Status**:
  `IF(value<=0.1,"OK","Info – ask the scheduler to re-date overdue work in P6")`.
* **Thresholds**: `share` 0.10 fraction.
* **Expected**: 0.06885048879002126 → OK. · **Show me**: `p6.firstWeek.histogram`.

#### RB-10 History weeks dated after the P6 data date
* **Logic**: weeks of the 104-week capacity grid with start > data date. **Status**:
  `IF(value=0,"OK","Info – confirm the period calendar with the P6 administrator")`.
* **Expected**: 4 → Info. · **Show me**: `rb.capacity.history`.

#### RB-11 600s history rows with negative hours (P6 corrections)
* **Logic**: count of history rows with Actual Hrs < 0 and team "6*" (all projects, all dates). **Status**:
  `IF(value=0,"OK","Info – corrections are netted into the weekly totals")`.
* **Expected**: 179 → Info. · **Show me**: `hist.weekly.line`.

#### RB-12 600s history hours (last 26 weeks) on hulls not counted
* **Logic**: Σ Actual Hrs [Period Start > HistEnd − 182, team "6*"] − Σ same over the counted list. **Status**:
  `IF(value<1,"OK","Info – copies/snapshots are expected here; add any real hull on Inputs")`.
* **Expected**: 699,378.43 → Info. · **Show me**: `hist.byProject.stacked`.

---

## 5. Cross-dataset checks (X)

#### X-01 PSR worked hours vs P6 history actuals
* **Datasets**: pva/psr + hist
* **Logic**: by team and ISO week (report 1 split is not possible – compare report 1 against W52 + W01 summed),
  PSR/PvA Worked vs P6 history Actual Hrs on the same hull (canonical), relative difference.
* **Thresholds**: `tolerance` 0.03 fraction (P6_Queries: TRSRCFIN reconciles to P6 actuals within 3 %);
  `minHours` 40 hours.
* **Severity**: review when |diff| > tolerance and both sides ≥ `{minHours}`.
* **Expected**: no golden (needs both uploads joined).
* **Show me**: `x.compare.dumbbell`.

#### X-02 Teams or hulls in one dataset only
* **Datasets**: any two
* **Logic**: production team codes and canonical hulls present in one dataset but not the other.
* **Thresholds**: none. · **Severity**: info.
* **Expected**: assignments-only team 611; history-only 602, 603, 605, 608, 6200, 657, 659, 692, 714, 741, 742, 756;
  PvA-only 621, 658, 668, 674, 683, 754 (vs PSR).
* **Show me**: `x.diff.table`.

#### X-03 Project-code normalisation collisions
* **Datasets**: any
* **Logic**: two different non-copy raw codes mapping to one canonical hull; unrecognised codes; content
  duplicates across canonical hulls (from H-08).
* **Thresholds**: none. · **Severity**: review.
* **Expected**: name collisions 0; unrecognised 0 (`038 - IMS - 12/25` maps to S038 by rule); content: ST01/T120,
  ST02/T121, T120 ≈ S040.
* **Show me**: `hist.duplicates.table`.

#### X-04 Data dates and report weeks out of step
* **Datasets**: asg + pva/psr
* **Logic**: P6 data date vs the PSR's last report week Sunday. (Two P6 sources with the same data date but
  different content were a summary part of X-04 until QA 2026-12-02; they are X-07 now, row by row.)
* **Thresholds**: `maxWeeksApart` 2 weeks.
* **Severity**: review.
* **Expected**: P6 data date 2026-11-15 (2026-W46) vs PSR last report 2026-W45 (Sunday 2026-11-08) → 1 week apart,
  OK.
* **Show me**: `x.diff.table`.

#### X-05 Week-over-week changes between uploads of the same source
* **Datasets**: two uploads of one kind
* **Logic**: diff by key (`taskrsrc_id`; Project + Period Start + Team; report × ship × code; sheet cell) – hours
  that changed in already-closed weeks.
* **Thresholds**: `tolerance` 0.5 hours.
* **Severity**: review closed-week changes; info added/removed keys.
* **Expected**: Query3 → P6_History: 1 hours change (−31 h, period 2026-07-20), 4 activity-count changes;
  Query2 → P6_Data: Budget 357 rows (net −56,874.25), Remaining 498 (net −87,018.04), Actual 2 (+11.0) at any
  difference; with the 0.5 h tolerance the check counts 356 Budget and 497 Remaining rows (one 0.5 h change each;
  re-measured QA 2026-12-02).
* **Show me**: `x.diff.table`.

#### X-06 Assignment actuals vs cumulative history
* **Datasets**: asg + hist
* **Logic** (new, B §10): per team on the In Scope hulls, Σ assignment Actual Hrs vs Σ history Actual Hrs up to
  the data date.
* **Thresholds**: `tolerance` 0.03 fraction.
* **Severity**: info.
* **Expected**: no golden (history covers only 156 weeks, so long-running hulls are expected to differ).
* **Show me**: `x.compare.dumbbell`.

#### X-07 Same data date, different content
* **Datasets**: two P6 sources (asg and/or hist) with the same data date – e.g. the Rebalancing workbook's
  `P6_Data` / `P6_History` and the Queries export's `Query2` / `Query3` (new, QA 2026-12-02 CM-04).
* **Logic**: consecutive P6 sources in the comparison order (data date; at an equal date the raw pull before the
  Rebalancing workbook built on it; then upload time) whose data dates are equal and whose `contentHash` differs.
  Assignments are joined on `taskrsrc_id`: keys only in A / only in B; Remaining, Budget and Actual Hrs differing
  by more than `{tolerance}`; Status differing; total Remaining A vs B. History rows are joined on project +
  period start + team (Actual Hrs, Activities Worked; total Actual). One finding per pair and table, one per team
  with differing rows.
* **Thresholds**: `tolerance` 0.01 hours (P6 exports carry two decimals; with 0.5 one 0.5 h Remaining and one 0.5 h Budget difference would be missed – 497 / 356 instead of 498 / 357).
* **Severity**: review for the pair; info per team.
* **Expected** (Query2 = A, P6_Data = B, both 2026-11-15): 6 assignments only in Query2, 38 only in P6_Data; of
  18,522 in both, 498 differ in Remaining Hrs, 357 in Budget Hrs, 73 in Status (and 2 in Actual Hrs); total
  Remaining 2,564,646.93 vs 2,478,918.89 h (B − A −85,728.04 h, i.e. Query2 carries 85,728 h more).
  History, Query3 = A vs P6_History = B: 159 rows only in Query3, 831 only in P6_History (the two pulls cover
  different week windows), of 26,664 in both 1 differs in Actual Hrs and 4 in Activities Worked; total Actual
  12,663,943.10 vs 13,159,712.75 h (B − A +495,769.65 h).
* **Show me**: `x.reconcile.table` – every differing assignment with its A value, B value and delta (paged).

---

## 6. Data-confidence rating colours

| Rating | Colour (token / light / dark) |
|---|---|
| Good | `rating.good` #2E7D32 / #66BB6A (green) |
| Review | `rating.review` #B26A00 / #FFB74D (amber) |
| High review | `rating.highReview` #C62828 / #EF5350 (red) |
| Insufficient | `rating.insufficient` #757575 / #9E9E9E (grey) |
| No evidence | `rating.noEvidence` #9E9E9E / #757575 (grey) |
| Not comparable | `rating.notComparable` #1565C0 / #64B5F6 (blue) |

---

## 7. Insight templates (rule-based reasoning engine)

Each insight = rule id → sentence template; placeholders `{name:format}` (`0%`, `0.00`, `#,##0`); ranked by
severity, then impact hours. "Top findings" = the first N for the current filter. Every insight lists its rule,
numbers and thresholds and a next step. Next steps name the insight's entity and numbers (QA 2026-12-02 CM-24); the
shared Bottlenecks confirm / fix / prevent texts of a cause (§8.1) are attached as `Insight.cause` and shown once per
cause on the Insights page instead of on every card. Rules that read the rebalancing model instead of a check carry an
empty `sourceCheckIds` and say what they read in `derivedFrom`.

| Rule | Reads | Fires when | Template | Next step | Severity |
|---|---|---|---|---|---|
| `INS-SPIKE-MASK` | PVA-04, PVA-12 | spike share > 0.50 (`spikeHigh`), **or** spike share > 0.25 (`spikeGood`) and recent ratio < 0.9 × YTD ratio | `{team} {name}: {spikeShare:0%} of its Planned hours were posted in {spikeWeeks}, so its YTD ratio of {ytdRatio:0.00} overstates recent performance ({recentLabel} ratio {recentRatio:0.00}).` | Ask the PSR owner whether the {spikeShare} of {team}’s Planned hours posted in {spikeWeeks} are batch credits, and judge {team} on its {recentLabel} ratio, not the YTD one. | review |
| `INS-ZERO-PLANNED` | PVA-03 | share > 0.20 | `{team} {name}: {share:0%} of its worked hours ({hours:#,##0} h) were booked in weeks with no Planned hours, so its Planned/Worked ratio is not a productivity measure.` | Find where the progress for the {hours} h {team} worked without Planned hours is credited (another code or week) before using its ratio. | high |
| `INS-RATING` | PVA-11 | rating ∈ High review, Insufficient | `{team} {name} is rated {rating} because {reason}.` (`reason` = the first failing rule in words) | Leave {team} out of productivity comparisons until this is cleared: {reason}. | per rating |
| `INS-RECENT-DROP` | PVA-12 | YTD ≥ 1 and recent < 0.9 | `{team} {name}: YTD Planned/Worked is {ytdRatio:0.00} but only {recentRatio:0.00} in {recentLabel}; batch postings may mask a recent shortfall of {gap:#,##0} h.` | Go through {team}’s {recentLabel} reports with its team lead: the YTD ratio hides a recent shortfall of {gap} h. | review |
| `INS-STREAK` | PVA-13 | current streak ≥ 6 | `{sheet}: Actual has exceeded Planned for {streak} weeks in a row ({hours:#,##0} h over).` | Ask the owner of sheet {sheet} whether earned hours are credited late: {hours} h over Planned in {streak} weeks. | review |
| `INS-NEGATIVE` | PVA-06 | ≥ 3 negative pairs in a workstream | `{team} {name} has {count} negative Planned/Actual entries ({hours:#,##0} h); validate the reversals/corrections – not automatically an error.` | Validate the {count} negative entries of {team} ({hours} h) in the PVA-06 register. | info |
| `INS-HEADER-TRAP` | PVA-14, PVA-27 | any | `Sheet {sheet}: week headers skip {missing}; values were mapped by label, so report weeks {missing} are missing from this sheet.` | Re-export sheet {sheet} with report weeks {missing} in its headers. | high |
| `INS-GROWTH` | P6-01 | family/team pooled growth ≥ 15 % | `{entity}: completed and in-progress work is {growth:0%} over budget ({eac:#,##0} h EAC vs {budget:#,##0} h budget), so remaining hours are probably understated.` | Re-estimate the remaining work of {entity} (EAC vs budget) or raise its margin on Inputs; cause "Hours growing beyond budget" (§8). | review |
| `INS-OVERDUE` | P6-07 | team share > 15 % | `{team}: {share:0%} of its remaining hours ({hours:#,##0} h) are dated in the first week after the data date – overdue work stacked on the data date.` | Have the scheduler re-status and re-date the {hours} h of {team} stacked on the first week; cause "Overdue work dated on the data date" (§8). | review |
| `INS-NO-FLOAT` | P6-09 | team share ≥ 30 % | `{team}: {share:0%} of its remaining hours have no float.` | Protect {team}’s zero-float work first when capacity is short; cause "No float" (§8). | review |
| `INS-RATE-NEEDED` | P6-21 | need > 1.5 × recent | `{team} needs {need:#,##0} hrs/week to finish by {finish} but has booked {recent:#,##0} hrs/week over the last 26 weeks ({ratio:0.0}×).` | {team}: find about {gap} = {need} − {recent} more hrs/week to finish by {finish}, or plan a later finish; cause "Not enough capacity" (§8). | high |
| `INS-COUNTED-DUP` | H-08, H-14 | both counted | `{a} duplicates {share:0%} of {b}'s history and both are counted in capacity, inflating the Best 13-week capacity from {without:#,##0} to {with:#,##0} hrs/week.` | Remove {a} or {b} from "Hulls counted in capacity history" (capacity {with} → {without} hrs/week) or confirm the double count is intended. | high |
| `INS-COPY-HOURS` | H-04 | hours > 0 | `{hours:#,##0} h of 600s history in the last 26 weeks sit on copies/snapshots ({projects}); they are not counted in capacity.` | Confirm that {projects} are copies or snapshots ({hours} h); add any real hull on Inputs. | info |
| `INS-BOTTLENECK` | the rebalancing model's Bottlenecks table (no check id; not RB-08) | family severity High/Medium | Bottlenecks evidence (§8.2), verbatim | the family's what-to-do text (§8.3), verbatim; cause guidance (§8.1) once per cause | High → high, Medium → review |
| `INS-WATCH` | the rebalancing model's Teams to watch table (no check id) | reading ≠ "Keeping pace…" | Teams-to-watch readings (§8.4), verbatim | Team {team}: remaining, rate needed, recent and best 13-week rate; cause guidance (§8.1) once per cause | review |

Example (§8.1 of the spec) rendered from the real data: *"618 E/R & Machinery Final Outfitting: 64% of its Planned
hours were posted in W14 and W36, so its YTD ratio of 1.64 overstates recent performance (W40–43 ratio 0.42)."*
(618: spike share 64.31 %, YTD 96,580 / 58,857 = 1.6409, recent slots 40–43 3,317 / 7,967 = 0.416; the spec's
"65%" is a rounding of an older figure – the data gives 64 %.)

---

## 8. Bottlenecks texts (rebalancing workbook, verbatim – reused as next steps)

### 8.1 Causes – how each is recognised, confirmed, fixed and prevented (Bottlenecks rows 54–61)

| Cause | How the workbook recognises it | How to confirm (what to collect) | Fix now, and prevent next time |
|---|---|---|---|
| Not enough capacity | The weekly rate needed to hold the P6 finish is higher than the best rate the trade has sustained for 13 weeks ("Needed ÷ capacity" above 100%). | Compare the current roster and approved hires for the trade with the "Rate needed" figure. Check subcontract and overtime options. | Fix: Add people, overtime or subcontract for the quarters shown; or accept the later finish and re-date successors in P6. Prevent: Size each crew from the remaining-hours curve at every update, and start hiring one lead time ahead of the peak. |
| Overdue work dated on the data date | At least half of the trade's peak backlog is hours that P6 dates in the first week: unfinished, out-of-sequence or zero-duration work stacked on the data date. | In P6, filter the trade for Remaining Finish within a week of the data date. List the not-started and zero-duration activities. | Fix: Re-status progress and give the work realistic remaining durations and dates. Prevent: Status every open activity at each update; never leave remaining hours on an activity with no remaining duration. |
| Peak overload (timing) | The total fits within capacity, but some quarters ask for more than the trade can deliver, and the excess is not overdue work. | Look at the trade's quarterly chart (section 2). Check float on the activities in the peak quarters. | Fix: Level within float, split long activities, or let the lower-priority hull wait. Prevent: Resource-level the P6 schedule against trade capacity before it is issued. |
| Hours growing beyond budget | Completed or in-progress work has used 15% or more above its budget, so the remaining hours are probably understated. | Compare budget and actual hours by activity; review rework and change codes (607, 655) and the reasons recorded. | Fix: Re-estimate the remaining work for the trade, or raise its margin on Inputs. Prevent: Feed actual hours per activity back into the estimate for the next hull. |
| Crew below its proven rate | The trade is booking less than 60% of the best rate it has sustained. | Compare today's headcount with the headcount in its best quarter (Capacity sheet shows when that was). | Fix: Rebuild or transfer in the crew before the peak quarter. Prevent: Keep a staffing plan by trade that follows the demand curve. |
| Shared with other hulls | 30% or more of the trade's recent hours went to hulls outside these three. | Review the remaining work for this trade on the other hulls. | Fix: Agree priorities across hulls and adjust "Reserved for other hulls" on Inputs. Prevent: Plan trade capacity yard-wide rather than hull by hull. |
| No float | 30% or more of the trade's remaining hours are on activities with zero or negative total float. | List the trade's zero-float activities in P6 and confirm the logic driving them. | Fix: Protect these activities first when capacity is short. Prevent: Review float trends by trade at each update. |

### 8.2 Evidence template (Bottlenecks column F)
* No capacity history: `No hours were booked by this trade on counted hulls in the last two years, so its capacity cannot be measured.`
* Otherwise: `Needs {M:#,##0} hrs/week to hold its P6 finish; proven capacity is {G:#,##0} ({N:0%} of capacity). The peak quarter asks for {O:0.0} times capacity. {P:#,##0} hrs are dated in the first week. Work runs up to {J} quarter(s) behind P6; peak backlog {K:#,##0} hrs.` + line break + `Also: ` + the fragments that hold, in order: `Completed work ran {Q:0%} over budget. ` (Q ≥ 0.15) · `In-progress work is running {R:0%} over budget. ` (R ≥ 0.15) · `The crew is at {S:0%} of its proven rate. ` (S < 0.6) · `{T:0%} of its recent hours went to other hulls. ` (T ≥ 0.3) · `{V:0%} of its hours have no float. ` (V ≥ 0.3); none → `no other factors identified.`
* Golden (Paint): "Needs 7,531 hrs/week to hold its P6 finish; proven capacity is 6,884 (109% of capacity). The
  peak quarter asks for 2.4 times capacity. 13,069 hrs are dated in the first week. Work runs up to 2 quarter(s)
  behind P6; peak backlog 156,197 hrs.\nAlso: The crew is at 39% of its proven rate. 31% of its recent hours went
  to other hulls. "

### 8.3 What-to-do template (Bottlenecks column G)
* Not enough capacity: `Add about {ROUNDUP((M−G)/StdHrsWk,0)} people ({M−G:#,##0} hrs/week) until {H} to hold P6, or plan for this trade to finish in {I}. It is booking {E:#,##0} hrs/week today.`
* Overdue work dated on the data date: `Ask the scheduler to re-status and re-date the {P:#,##0} hrs dated in the first week (about {MAX(1,ROUND(P/G,0))} week(s) of this trade's capacity). The rest of its plan fits within capacity.` (singular "week" when ROUND ≤ 1)
* Peak overload (timing): `Total hours fit within capacity. Level the peak: about {K:#,##0} hrs move later by up to {J} quarter(s). Average float is {U:0} weeks.`
* Otherwise: `Enter a manual capacity for this trade, or confirm its hours are booked under another Team code.`
* Golden: Paint "Add about 17 people (647 hrs/week) until Q4 2027 to hold P6, or plan for this trade to finish in
  Q1 2028. It is booking 2,717 hrs/week today."; Outfitting "Ask the scheduler to re-status and re-date the 66,850
  hrs dated in the first week (about 7 weeks of this trade's capacity). The rest of its plan fits within
  capacity."; Field support "Total hours fit within capacity. Level the peak: about 44,132 hrs move later by up to
  1 quarter(s). Average float is 23 weeks."

### 8.4 Teams-to-watch readings (first rule that holds)
1. team blank → "" · 2. remaining < 0.5 → `No remaining hours.` · 3. best ≤ 0 → `No capacity history for this team.`
4. first-week ≥ 0.5 × remaining → `Overdue work: {D:#,##0} hrs ({D/C:0%} of its hours) are dated in the first week – re-status and re-date in P6.`
5. rate needed > best → `Not enough capacity: needs {E:#,##0} hrs/week on average against {best:#,##0} proven – about {ROUNDUP((E−best)/StdHrsWk,0)} more people.`
6. first-week ≥ 0.25 × remaining → (sentence 4) · 7. rate needed > recent → `Crew must grow: booking {recent:#,##0} hrs/week now, needs {E:#,##0} on average.`
8. else → `Keeping pace at its current rate.`

Measured text: `Recent {recent:#,##0} hrs/week; proven {best:#,##0} hrs/week. ` + `No completed work yet.` |
`Completed work came in on budget ({CB:#,##0} budget hrs).` | `Completed work ran {|ratio|:0%} over|under budget ({CB:#,##0} budget hrs).`
Golden: 671 "Not enough capacity: needs 5,303 hrs/week on average against 3,169 proven – about 54 more people.";
653 "Keeping pace at its current rate."; 654 "Crew must grow: booking 1,598 hrs/week now, needs 1,880 on average."
(all 12 in `golden/rebalance.json → teams_to_watch`).

---

## 9. Implementation notes (checks stream, `@chartmaker/checks`)

Where the implementation deviates from or refines the text above. Every item is covered by a unit test; the
golden tests (`packages/checks/test/golden.*.test.ts`) assert the expected results on the real files.

* **Datasets** are selected by the tables they carry (a Rebalancing workbook is one bundle with assignments,
  history and Inputs). Single-dataset checks run on every dataset in scope: findings are merged (ids carry the
  dataset id), counts are summed and `value` is the first dataset's. Upload-to-upload checks (P6-26…28, H-09/10,
  X-05, X-07) compare consecutive uploads ordered by data date, then (at an equal date) a raw P6 pull before the
  Rebalancing workbook built on it, then `uploadedAt` – so the pairs do not depend on the order the files were
  uploaded in. They also read `CheckContext.previous`: the app's check scope (QA CM-05, ASSUMPTIONS A-49) passes,
  per dataset kind, the selected or newest upload as the scope and the upload just before it as "previous";
  only these checks see the previous upload. RB checks run `@chartmaker/rebalance`
  `runScenario` once per run (or reuse a result passed in) on the uploaded Inputs, else the workbook defaults.
* **Shared thresholds**: `spikeWeeks` is owned by PVA-04; `slotMode`, `notComparableTeams`, `minActivePairs` by
  PVA-11. A profile value on the owner applies to every check using the key unless that check overrides it.
* **Ratings map** keys are `sheet:code` (`610:612`). PVA-13 always works on column positions (ALL TABLES
  columns); PVA-12 `fixed-slots` uses column positions whatever the slot mode. PVA-01/02/22/23 order weeks by
  report index and leave fixed-price 7xx contracts out.
* **PVA-19 / PVA-20** compare Code lines only (as research A `raw_checks.py`); % Comp decreases skip blank
  reports. PVA-20 keeps the catalogue tolerance 0.1 points (research used 0.051), so its Prod % counts differ
  from §1's figures (Overall 20,390 ok / 521 off; Period 8,006 / 1,226; % Comp decreases 377).
* **PVA-36** keys Code rows by (report, ship, code) and other levels by (report, ship, level, node key): 14
  duplicates, all code 699.
* **PVA-30/31/32** report the parser's warnings (`hardcoded-total`, `uncached-formula`, `stale-cache`,
  `stale-label`) and the KPI cells. **PVA-33** audits the reader's chart inventory (`structure.pva.charts`: 237
  charts on the sample, equal to research A's `pva-chart-inventory.csv`): 2 band, 36 unnamed-series (35 K4 +
  the 700 weekly chart) and 30 trapped-label findings, no reference or title mismatch. **PVA-38** compares the Review's ratings (0 differ), its workstream / sheet tables and headline with
  the live values (46 hard-coded snapshot values differ on the sample).
* **P6-11** compares serials including the time of day (reproduces Query2's 2 rows); **P6-18** uses the raw
  serial difference RF − PF (759 later / 47 earlier, +3.54 d); **P6-19** flags rows at or above the percentile and
  measures durations as RF − RS. **P6-07** counts a blank Remaining Finish as first-week work (workbook).
* **P6-21** counts `needAboveRecent` / `needAboveMultiple` including teams without recent history (41 / 32, as the
  research lists). **P6-30** flags a 6x0 resource only when it differs from the row's own team (54 + 4 rows).
* **H-08** reports the all-rows identical share of the direction with the larger share (T.120 in S.040 94.68 %,
  857,204.83 h) and fires when that or the overlap-period share reaches `{share}`; on a tie the copy (or the
  later code) is named as the duplicate. **H-12** flags periods starting on or after first period +
  `{windowWeeks}` weeks: Query3 23 and 30 Nov (as §3); on P6_History this also includes 30 Nov besides 7 Dec.
* **H-05** needs 13 full prior weeks before a week can be a spike (research B). **RB-03**: canonical team codes
  are always text, so the value is `Text`; a count of numeric team cells is not available from canonical rows.
* **Scope** ("Top findings for the current filters") applies `values`, `range`, `dateRange`, `weekRange`,
  `reportWeekRange`, `tree` and `text` clauses to the fact tables; `flagged` and `rating` clauses are ignored. The
  department of a team falls back to the expected-department rule when the team master lacks it.
