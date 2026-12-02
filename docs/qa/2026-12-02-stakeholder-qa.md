# Chartmaker – stakeholder QA issue log

Build under test: `http://localhost:5173` (Vite dev, "Chartmaker 0.1.0"), tested 2026-12-02 in Chrome at about 1206 px width with filter and inspector panes open.
Data: `Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx` (workbook) and `Rebalancing Dataset Queries.xlsx` (Query2 + Query3).
Method: used the app, then recomputed the numbers independently from the raw .xlsx files in Python. Items marked **[verified]** were recomputed from raw data. Items marked **[re-check]** were seen once and need confirming.

Severity: **P1** wrong or misleading numbers/verdicts · **P2** functional bug · **P3** UX, layout, accessibility, polish.

---

## 1. What I verified as correct

| Area | Result |
|---|---|
| Upload detection | Query2 and Query3 detected at 100% confidence. Row counts match the raw sheets (18,528 and 26,823). |
| Rebalancing summary vs the workbook's own *Results* sheet | All match: remaining 2,163,851 h; margin 15.8%; remaining incl. margin 2,504,838; capacity 76,380 h/wk (1,909.5 people); P6 and rebalanced finish Q1 2028; peak backlog 208,200; lag 1 qtr; capacity needed for target 29,469. The Data checks tab matches the sheet's checks for the rows I could read (RB-01 to RB-11). |
| Quarterly demand and rebalanced grid | Both sum to 2,504,838. |
| Explore – remaining hours by team | Per-team values and the total (2,478,919) match `P6_Data`. The 600-series subtotal (2,163,849) equals the Rebalancing "Remaining in P6". The nine zero-remaining teams are exactly right. |
| Check P6-12 | 15 non-600-series teams (711–755), exactly as in the raw data. |
| Check P6-11 | 2 findings on Query2, 0 on the workbook; both match the 2 raw rows with Remaining Start > Remaining Finish. |
| Weekly history (Query3) | Every sampled ISO-week total matches raw data. The 4 missing weeks are real gaps in the source. |
| H-08 | T.120 duplicates 94.68% of its rows (1,691 of 1,786) and 857,205 h of S.040 – exactly as stated. |
| Behaviours that work well | Cross-filter click and URL-encoded filters; duplicate-priority validation; empty-name save blocked; delete confirmation; dashboard save/delete round-trip; datasets survive a page reload; light theme looks fine; "Show me" drill-down. |

---

## 2. Issues

### P1 – numbers or verdicts a stakeholder could act on wrongly

**CM-01 "Growth vs budget" is a sum/average of per-assignment ratios [verified]**
- Repro: Explore → Presets → "Growth vs budget by team" (Query2 or workbook).
- Actual: the preset uses **Avg of ratios**, shown as integers. Team 613 shows "2"; its hours-weighted growth is +25.4%. Team 607 shows "35" from one assignment with 148 budget hours. Adding the measure with the default **Sum** gives meaningless figures, e.g. team 632 = 861 (real EAC − budget = +16,908 h) and team 748 = 833.
- Also: values like 0.4 display as "0" because there is no % formatting.
- Fix: compute ratio measures at aggregate level (ΣEAC / ΣBudget − 1) or offer VAC in hours. Restrict allowed aggregations per measure and format as %.

**CM-02 Rebalancing says "OK" while Checks flags the capacity basis as double-counted [verified]**
- Repro: Rebalancing → banner "OK – plan is current and optimal / Data checks OK". Checks → H-08 (High) says T.120 duplicates S.040 "and both are counted in capacity – double counting".
- Impact: I reproduced the workbook's capacity from `P6_History` as best 13-week average of 600-series hours across the counted hulls (80,380) minus 4,000 reserved = 76,380. Excluding T.120/T.121/ST02 gives about 59,860 − 4,000 ≈ **55,860 h/wk, roughly 25% lower** (about 500 fewer people-equivalents). The finish dates and "no backlog" story depend on that.
- The app matches the Excel workbook's logic, so this is a gap in the new app rather than a parity bug. It has the information and does not use it.
- Fix: show relevant High findings (H-08, H-04, RB-12) on the Rebalancing page, and add a "capacity excluding duplicate hulls" row to Capacity scenarios.

**CM-03 Checks that did not run are shown as a green "OK" [verified]**
- Repro: Checks → right-hand "Check results" list. 46 of 101 checks (all PVA-xx, P6-26/27/28, H-09/10, X-01/04/05, …) show "not enough data" plus a green **OK** badge. The KPI "Checks run 101" counts them.
- Fix: use a neutral "Not run" status, and show "Checks run: 55 of 101".

**CM-04 Two P6 sources with the same data date disagree and nothing flags it [verified]**
- Workbook `P6_Data` and `Query2` both say data date 2026-11-15, but 38 assignments exist only in the workbook and 6 only in Query2. Of 18,522 common assignments, 498 differ in Remaining Hrs, 73 in Status and 357 in Budget. Total remaining is 2,478,919 vs 2,564,647 (+85,728 h).
- The "between uploads" checks (P6-26/27/28, X-05, H-09/10) stay "not enough data" because the dates are equal.
- Fix: add a reconcile check ("same data date, different content") and a diff view.

**CM-05 Finding totals depend on upload order [observed twice]**
- With the workbook already loaded, uploading Query2/3 gave 748 findings (56 High). Re-uploading both files (6 datasets) gave 756 (51 High). After removing the duplicates and reloading (3 datasets, identical data to the first case) it was 748 (56 High) again.
- Same data should give the same register. It is unclear which datasets the register covers (the dropdown's "(checked)" tag moves around).

### P2 – functional bugs

**CM-06 Plain "Pie" can't be selected; React key warning [verified]**
- Explore → Chart type: "Donut" and "Pie" both have `value="pie"`. Choosing "Pie" snaps to "Donut".
- Console: "Encountered two children with the same key … pie" from `ChartOptions` (`ExplorePage.tsx:458`), repeated on every render.

**CM-07 KPI tile clips large values [verified]**
- Dashboards → KPI at default size (3×2): "2,478,919" has 146 px of content in a 106 px box. It is cut off and gets an inner scrollbar.
- Fix: auto-fit or compact notation (2.48 M).

**CM-08 Upload report miscounts files [verified]**
- One file → "2 dataset(s) loaded from 2 file(s)". Two files → "3 dataset(s) loaded from 3 file(s)". It counts datasets as files.

**CM-09 No duplicate-upload handling [verified]**
- Re-uploading the same two files created 3 more datasets. The Dataset dropdown then listed 6 entries with identical labels, differing only in a hidden id suffix. Labels have no upload time and are truncated.
- "Remove" on Home acts immediately with no confirm or undo.

**CM-10 Home "Rows" overstates source rows [verified]**
- Query2 shows 23,368 (18,528 source rows + 4,840 dimension rows). The workbook shows 50,966 (raw sheets total 46,055). Show source rows, or label them "facts + dimensions".

**CM-11 Rebalancing levers accept nonsense**
- Custom margin −50% is accepted, still shows "OK – plan is current and optimal", and halves demand. 500% is accepted. Capacity factor −100% silently gives 0 capacity. The app handles standard hours = 0 gracefully (people shown as "–").
- Suggest min/max/step and an inline warning.
- Duplicate priorities are caught, but the message says "Fix on Inputs" while the control is on this page.

**CM-12 Time charts hide missing weeks [verified]**
- Query3 has no rows for 2023-W51, 2024-W52, 2026-W04 or 2026-W28. The line chart has 154 points and connects across the gaps (dim_week has 158). H-03 flags them but the chart doesn't show it.
- Suggest gap-filled axis, broken line, or a marker.

**CM-13 Presets and titles ignore dataset capability**
- On Query2/Query3, "Planned vs Actual – weekly shaded gap" is offered. After applying it the wells show raw `planned`/`actual` chips, the banner says 'Field "planned" not found', and the canvas says "Nothing to draw yet – add a field to Y values" and "0 rows matched".
- After switching to Line, the chart title still reads "Planned vs Actual – weekly shaded gap".
- Suggest greying out incompatible presets and re-deriving the default title.

**CM-14 "Show me" table sort and size [verified]**
- H-08 says duplicated projects "show identical rows side by side". The table is sorted by project, so T.120's twin of S.040's first row is 2,506 rows later. About 4,400 `<tr>` are rendered with no virtualization or paging.
- Suggest sorting by period/team then project.

**CM-15 Team axis order and mixing [verified]**
- Teams sort as text (6100 sits between 607 and 611). Seven 4-digit department-level codes (6100, 6300 … 6900) are plotted alongside 3-digit teams. H-06 flags these, but the chart doesn't separate them.

**CM-16 Default chart is unreadable**
- The "float review" chart opens as a Pie of pie with 80 slices. The legend shows 28 of 80 entries with no "+52 more", and the secondary pie has no labels.
- A Bar chart of the same data has a fixed plot height of about 230 px, with 2 px bars and every third label. There is no visible Top-N/Other control or auto-height.
- Nine teams have zero remaining hours and still take a slice or bar.

### P3 – UX, layout, accessibility

**CM-17 Panes squeeze the canvas.** Filters (≈300 px) plus inspector (≈300 px) leave ≈575 px at this width.
- Checks register: Finding column about 100 px wide (very tall rows), Evidence panel clipped, horizontal scroll inside vertical scroll.
- Rebalancing: results column cramped, tabs truncated ("Capacity scenari…"), lever table wider than its card, the Export button sits against the card edge.
- Dashboards: all tiles stack in a single column.
- Panes don't auto-collapse. (I did not resize your browser window, so the narrow-screen test below is open.)

**CM-18 Evidence for aggregate findings is empty.** It says "Aggregate finding – see the chart." with a disabled "Show source" button, whose accessible name is the long phrase "Aggregate finding – no single source cell".

**CM-19 Accessibility.**
- The three Priority selects have no accessible name (they are announced as "1", "2", "3").
- Chart text alternatives call categorical series "falling overall" (e.g. teams 600 → 755).
- Extracted SVG titles lose spaces ("planand", "availablecapacity", "team(float review)") [re-check visually].

**CM-20 Title clipping.** The Explore title field is too narrow, so "(float review)" is hidden. Dashboard tile headers truncate to "Remainin…" next to the findings badge, and the title is repeated inside the tile.

**CM-21 Unlabelled scope difference.** KPI "Remaining hours" 2,478,919 vs Rebalancing "Remaining in P6" 2,163,851. Both are right, but the second is 600-series only (315,068 h of 7xx teams excluded). Add a scope badge.

**CM-22 Mixed units on one axis.** Remaining hours and Growth vs budget can be plotted on the same axis (the axis runs to −100,000) with no secondary axis or warning.

**CM-23 Wording and the Data page.**
- "Data stays in this browser tab" is not quite right, because datasets survive a reload.
- The Data table repeats the raw dataset id on every row, shows only the first 200 of 18,560 rows, and has no sort, search or paging.

**CM-24 Insights.**
- The "Next step" block repeats near-verbatim on many cards.
- #1 cites "Rule INS-BOTTLENECK from RB-08", but RB-08 shows 0 findings on Checks [re-check].

**CM-25 Report preview [re-check].** The Reports preview showed the Pie-of-pie tile as a legend plus empty grid, and the header "Report week –" is blank.

**CM-26 Toolbar reflow.** After the first save, Rename/Delete shift so the Delete button lands under the pointer (a "Delete" confirmation does follow).

**CM-27 Console noise.** Dozens of repeated duplicate-key errors drown out real errors (see CM-06).

---

## 3. Improvement ideas

1. Hours-weighted ratios as first-class measures; per-measure allowed aggregations; % formatting.
2. High-cardinality handling: Top-N + "Other", auto-height, natural sort, hide zeros, separate department-level codes.
3. Gate presets and chart types by dataset capability, and group the 37-item chart list.
4. A "Reconcile datasets" view (workbook vs Query exports vs history) and a dataset-compare check.
5. Show scope on every number (600-series vs all) and which dataset each page/check covers.
6. Rebalancing: sensitivity rows (excluding duplicate hulls, recent 26-week vs best 13-week) with the High checks inline.
7. Neutral "Not run" check state, and a per-dataset register filter.
8. Share links that include chart config, plus a clear note when a recipient lacks the dataset.
9. Undo toast for dataset removal, duplicate-file detection, upload timestamps in labels.
10. Offline/backend-down states for saved definitions (see below).

---

## 4. Not tested or limited

- **Backend down:** you mentioned the backend may be off. Save/rename/delete of a dashboard worked while I tested, but I did not observe or force a backend-unavailable state.
- **Planned vs Actual (PSR) workbook features:** 38 PVA checks, shaded-gap charts and the PSR templates need a PSR file, which I don't have. I did not load the synthetic demo.
- **Exports:** I did not trigger Excel/PDF/PowerPoint/image downloads.
- **Narrow windows and mobile:** not tested, because that would have meant resizing your browser window.
- **Not exercised:** Data → Team master / Project mappings edits, saved filter sets, Templates "Apply", keyboard shortcuts, undo/redo depth.
- **Cleanup:** the test dashboard was saved and deleted. The duplicate datasets I added were removed. The app currently holds your workbook plus Query2 and Query3, with the workbook active.
