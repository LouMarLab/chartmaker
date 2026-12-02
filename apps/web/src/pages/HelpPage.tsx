/**
 * Help: how to use the app, ISO weeks, checks, and the rebalancing model – rewritten for the app from the
 * Manhour Rebalancing workbook's Directions sheet (docs/research/C-rebalancing.md §12, §4.4).
 */
import type { ReactElement } from 'react';
import { useShell } from '../shell/shortcuts';
import { ChecksReference, ShortcutsReference, TemplatesReference } from './HelpExtras';
import { DATA_LOCATION_NOTE } from '../shell/ParseReportDialog';

const TOC: { id: string; label: string }[] = [
  { id: 'start', label: 'Getting started' },
  { id: 'weeks', label: 'Weeks (ISO, Monday to Sunday)' },
  { id: 'checks', label: 'Checks and insights (every check and its thresholds)' },
  { id: 'rebalancing', label: 'Manhour rebalancing – directions' },
  { id: 'templates', label: 'Templates' },
  { id: 'exports', label: 'Exports, notes and limitations' },
  { id: 'keys', label: 'Keyboard shortcuts' },
  { id: 'privacy', label: 'Your data' },
];

const CAUSES: { cause: string; recognise: string; confirm: string; fix: string }[] = [
  {
    cause: 'Not enough capacity',
    recognise: 'The weekly rate needed to hold the P6 finish is higher than the best rate the trade has sustained for 13 weeks (“Needed ÷ capacity” above 100%).',
    confirm: 'Compare the current roster and approved hires for the trade with the “Rate needed” figure. Check subcontract and overtime options.',
    fix: 'Add people, overtime or subcontract for the quarters shown; or accept the later finish and re-date successors in P6. Prevent: size each crew from the remaining-hours curve at every update, and start hiring one lead time ahead of the peak.',
  },
  {
    cause: 'Overdue work dated on the data date',
    recognise: 'At least half of the trade’s peak backlog is hours that P6 dates in the first week: unfinished, out-of-sequence or zero-duration work stacked on the data date.',
    confirm: 'In P6, filter the trade for Remaining Finish within a week of the data date. List the not-started and zero-duration activities.',
    fix: 'Re-status progress and give the work realistic remaining durations and dates. Prevent: status every open activity at each update; never leave remaining hours on an activity with no remaining duration.',
  },
  {
    cause: 'Peak overload (timing)',
    recognise: 'The total fits within capacity, but some quarters ask for more than the trade can deliver, and the excess is not overdue work.',
    confirm: 'Look at the trade’s quarterly chart. Check float on the activities in the peak quarters.',
    fix: 'Level within float, split long activities, or let the lower-priority hull wait. Prevent: resource-level the P6 schedule against trade capacity before it is issued.',
  },
  {
    cause: 'Hours growing beyond budget',
    recognise: 'Completed or in-progress work has used 15% or more above its budget, so the remaining hours are probably understated.',
    confirm: 'Compare budget and actual hours by activity; review rework and change codes (607, 655) and the reasons recorded.',
    fix: 'Re-estimate the remaining work for the trade, or raise its margin. Prevent: feed actual hours per activity back into the estimate for the next hull.',
  },
  {
    cause: 'Crew below its proven rate',
    recognise: 'The trade is booking less than 60% of the best rate it has sustained.',
    confirm: 'Compare today’s headcount with the headcount in its best quarter (the Capacity history tab shows when that was).',
    fix: 'Rebuild or transfer in the crew before the peak quarter. Prevent: keep a staffing plan by trade that follows the demand curve.',
  },
  {
    cause: 'Shared with other hulls',
    recognise: '30% or more of the trade’s recent hours went to hulls outside the modelled ones.',
    confirm: 'Review the remaining work for this trade on the other hulls.',
    fix: 'Agree priorities across hulls and adjust “Reserved for other hulls”. Prevent: plan trade capacity yard-wide rather than hull by hull.',
  },
  {
    cause: 'No float',
    recognise: '30% or more of the trade’s remaining hours are on activities with zero or negative total float.',
    confirm: 'List the trade’s zero-float activities in P6 and confirm the logic driving them.',
    fix: 'Protect these activities first when capacity is short. Prevent: review float trends by trade at each update.',
  },
];

/** The Help page. */
export default function HelpPage(): ReactElement {
  const openShortcuts = useShell((s) => s.setShortcutsOpen);
  return (
    <article className="help-article">
      <h1>Help</h1>
      <nav aria-label="On this page" className="card" style={{ marginTop: 16 }}>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {TOC.map((t) => (
            <li key={t.id}>
              <a href="#/help" onClick={(e) => (e.preventDefault(), document.getElementById(t.id)?.scrollIntoView())}>
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <h2 id="start">Getting started</h2>
      <ol>
        <li>
          <strong>Upload.</strong> Drop the Planned vs Actual PSR workbook, the Manhour Rebalancing workbook or the raw P6 exports (Query2 assignments, Query3 weekly
          actuals) on Home. Several files at once are fine. The app recognises each file by its sheet names and headers and shows an upload report: what it read,
          what it skipped and why, row counts, the week range and the data date.
        </li>
        <li>
          <strong>Check.</strong> Checks run automatically after every upload. A notification summarises them; the Checks page lists every finding.
        </li>
        <li>
          <strong>Fix mappings.</strong> If a project code is a copy or snapshot of a hull (e.g. <code>S.040aa-1</code>), mark it on Data → Project mappings. The checks
          re-run straight away.
        </li>
        <li>
          <strong>Filter.</strong> The filter panel on the left is always there. Every value shows how many rows it has under the other filters; red and amber dots mark
          values with High or Review findings. Filters can apply to all charts or be pinned to one chart. The address bar holds the filters, so copying it shares
          the view.
        </li>
        <li>
          <strong>Chart.</strong> Explore suggests chart types for the fields you pick – for Planned vs Actual data the shaded-gap chart comes first. Drag fields into the
          wells (or use + with the keyboard), choose sum, average, cumulative, rolling or share of total, and save the chart or a template. Undo and redo cover every change.
        </li>
        <li>
          <strong>Share.</strong> Put charts on a dashboard or into a report with headers, footers and page numbers; export images, data and PDF.
        </li>
      </ol>
      <p>
        <button type="button" className="btn sm" onClick={() => openShortcuts(true)}>
          Keyboard shortcuts
        </button>
      </p>

      <h2 id="weeks">Weeks (ISO, Monday to Sunday)</h2>
      <p>
        Every week in the app is an ISO 8601 week: it runs <strong>Monday to Sunday</strong> and belongs to the year of its Thursday. Week keys are written{' '}
        <code>2026-W45</code>.
      </p>
      <ul>
        <li>Week 1 of 2027 is Monday 4 January 2027 to Sunday 10 January 2027.</li>
        <li>
          Some years have a week 53. <strong>2026 has 53 weeks</strong>: W53 2026 runs from Monday 28 December 2026 to Sunday 3 January 2027. The team plans in 52-week
          windows, but week 53 is never dropped or merged.
        </li>
        <li>Quarters and months of a week are those of its Thursday, so a week is never split between two quarters.</li>
        <li>
          The PSR report weeks map to ISO weeks: report 1 (<code>2552 - 2601</code>) covers 2025-W52 and 2026-W01 together. The workbook’s “Week N” columns are mapped to
          real dates by their header label.
        </li>
        <li>Presets in the filter panel (year to date, last 4/13/26/52 weeks) end at the latest week with data.</li>
      </ul>

      <h2 id="charts">Working with charts</h2>
      <ul>
        <li>
          <strong>Measures filter</strong> – the Planned / Actual / Gap / Ratio and Cumulative boxes in the filter panel drive every chart that plots only weekly
          Planned vs Actual measures (the shaded gap, weekly lines and columns, the cumulative S-curves). Those charts draw the ticked measures, in that order, and
          running totals when Cumulative is ticked. With only one of Planned and Actual ticked, a shaded-gap chart is drawn as lines. Charts of other data (P6 hours,
          checks, rebalancing, KPI tiles and tables) ignore the selection, and nothing changes while no measure is ticked. Saved charts keep their own fields.
        </li>
        <li>
          <strong>Tooltips and Show source</strong> – hover a mark, or focus the chart and use the arrow keys, to see its values and the configured tooltip fields
          (Explore: Chart options → Tooltip fields). <em>Show source</em> (or the <kbd>S</kbd> key) lists the workbook cells (file, sheet!cell) behind the mark.
        </li>
        <li>
          <strong>Zoom, pan and brush</strong> – use the Zoom in / Zoom out / Reset zoom buttons, the <kbd>+</kbd> <kbd>−</kbd> <kbd>0</kbd> keys, or the mouse wheel while
          the chart has focus or Ctrl/⌘ is held (otherwise the wheel scrolls the page). Drag across a zoomed chart to pan. Drag (or Shift+drag) across a week axis to
          set the week range filter, or to zoom – choose in Settings → Charts. Click a legend entry to hide or show a series.
        </li>
        <li>
          <strong>Large results</strong> – charts query aggregated rows. When a query would return more than 5,000 groups, the chart shows the first 5,000 and says so;
          aggregate to a coarser grain or filter to see everything.
        </li>
        <li>
          <strong>Ratio measures</strong> – Growth vs budget (%), Planned / Worked and Hours per activity are always computed over the group as a ratio of sums (Growth =
          Σ EAC ÷ Σ budget − 1, hours-weighted), never summed or averaged per row, and are shown as %. Growth vs budget (hours) gives EAC − budget in hours.
        </li>
        <li>
          <strong>Many categories</strong> – pies and other part-of-whole charts show the top 15 plus “Other” above 20 categories and hide zero categories; horizontal
          bars grow with the number of categories. Change both under Chart → Categories. Team charts on P6 data include the department-level codes 6100 … 6900 (bookings on a
          department, not a team); the note under the chart names them and “Leave them out” (or Chart → Categories) removes them.
        </li>
        <li>
          <strong>Missing weeks</strong> – week axes run through every week; weeks without data are gaps in the line and are listed under the chart (Chart → Show empty
          cells as: gaps, zero or connect).
        </li>
        <li>
          <strong>Chart types</strong> – types the loaded data cannot draw are greyed out in Chart type with what they need (e.g. Scatter needs two numeric
          measures); when the wells are not yet enough, the chart says which field each well still needs.
        </li>
        <li>
          <strong>Scope</strong> – the line under every chart names the upload it reads, the teams it covers (All teams, 600-series teams, Team 612) and the hull and
          week filters; hover it for every filter. Home lists the same scope for each loaded dataset.
        </li>
        <li>
          <strong>Tables</strong> – click a column header to sort (ascending, descending, data order) or use Sort table; Table (CSV) and Table (Excel) in the
          chart’s export menu save the rows as shown.
        </li>
        <li>
          <strong>Share and reuse</strong> – Copy link copies a link that opens the chart with its filters; the recipient loads their own file to see it (the
          link holds no data). Chart style → Save as chart style keeps the formatting (colours, fonts, axes, legend, labels) without fields or data; Apply puts
          it on another chart.
        </li>
      </ul>

      <h2 id="checks">Checks and insights</h2>
      <p>
        <strong>Threshold profile</strong> – the automatic check runs use the profile marked <em>team default</em> (loaded at start-up), else the built-in workbook
        defaults. A profile picked in Settings, or the PVA-12 switch on the Checks page, applies for the rest of the session; the Checks page shows which profile is
        in use. <strong>PVA-12 recent window</strong>: the workbook’s own Review compares the year to date with fixed column slots (report weeks 40–43). The default
        keeps that workbook-compatible window; one click on <em>Last 4 reported weeks</em> makes the window follow the latest reported weeks of each upload.
      </p>
      <p>
        The check library is built in: Planned vs Actual / PSR checks (PVA), P6 assignment checks (P6), P6 history checks (H), the rebalancing data checks (RB) and
        cross-dataset checks (X). There is no AI anywhere: every finding comes from a <strong>named rule</strong> and its <strong>thresholds</strong>, and the register
        shows both, with the source cells.
      </p>
      <dl>
        <dt>Severity</dt>
        <dd>
          <strong>Info</strong> – worth knowing. <strong>Review</strong> – look at it before you rely on the numbers. <strong>High</strong> – the numbers are likely
          misleading until it is fixed.
        </dd>
        <dt>Data-confidence rating</dt>
        <dd>Each workstream gets one of No evidence, Not comparable, Insufficient, High review, Good or Review, tested in that order.</dd>
        <dt>Thresholds</dt>
        <dd>Every threshold is editable on Settings → Threshold profiles. A profile stores only what you change; a team admin can make one the team default.</dd>
        <dt>Show me</dt>
        <dd>Opens the chart that demonstrates a finding with the finding’s filter pinned to it.</dd>
        <dt>Insights</dt>
        <dd>The top findings for the current filters, written as sentences from fixed templates, each with a next step.</dd>
        <dt>Reconcile datasets</dt>
        <dd>
          Compares two uploads of the same table row by row – P6 assignments (by taskrsrc_id), P6 history, Planned vs Actual weekly hours or the PSR table: what is only in A, only in B, which fields differ, the
          totals of both, and where (by team and project). Filter, sort and export the differences to CSV or Excel. It runs in this tab; nothing is sent anywhere.
        </dd>
      </dl>

      <h3>Every check and its thresholds</h3>
      <ChecksReference />

      <h2 id="rebalancing">Manhour rebalancing – directions</h2>
      <p className="small muted">Rewritten for the app from the Directions sheet of the Manhour Rebalancing workbook.</p>
      <h3>What it does</h3>
      <p>
        It takes the remaining 600s P6 hours for the modelled hulls, adds a margin, and compares them quarter by quarter with the hours the shop can actually deliver.
        Hours that do not fit are moved into later quarters, so that work finishes as early as capacity allows, in your priority order. Hours already worked are never
        changed. The app recalculates instantly when you move a lever – there is no Solver step – and confirms that the plan is optimal with its own linear-programming
        check (“OK – plan is current and optimal”).
      </p>
      <p className="callout">
        <strong>It is a capacity check, not a new schedule.</strong> The model never starts work before its P6 date and does not re-run P6 logic. If a late trade delays
        its successors, P6 must be re-scheduled to show it. Treat finish dates as the earliest possible and use the lag as the warning sign.
      </p>
      <h3>The levers</h3>
      <ul>
        <li>
          <strong>Projects and priority</strong> – priority 1 gets capacity first (each priority once); the milestone month caps where P6 hours may sit (hours dated after
          it are pulled back into it).
        </li>
        <li>
          <strong>Margin</strong> – Historical (actual ÷ budget − 1 over completed 600s work, without the back-charge teams, within the bounds), Custom, or Blend (the
          average of the two); applied to all remaining work or to not-started work only.
        </li>
        <li>
          <strong>Capacity</strong> – measured from hours actually booked: the best 13-week average of the last two years (windows checked every 4 weeks), the recent
          26-week average, or a manual figure; times the capacity factor, less the hours reserved for other hulls.
        </li>
        <li>
          <strong>Demand spreading</strong> – by P6 dates (each assignment’s remaining hours spread evenly over working days between its remaining start and finish) or
          as a curve (flat, front-loaded, back-loaded or bell) over each project’s P6 window.
        </li>
        <li>
          <strong>Target date and lists</strong> – the target for “capacity needed”, the trade family shown in detail, the hulls counted in capacity history, the teams
          excluded from the margin history and the teams to watch.
        </li>
      </ul>
      <h3>How to read the results</h3>
      <dl>
        <dt>P6 finish</dt>
        <dd>The quarter in which P6 schedules the last remaining hour.</dd>
        <dt>Rebalanced finish</dt>
        <dd>The quarter in which the last hour is worked once capacity is respected.</dd>
        <dt>Backlog</dt>
        <dd>Hours that P6 planned to have done by a quarter end but that the shop has not yet reached. Peak backlog is its highest value.</dd>
        <dt>Lag behind P6</dt>
        <dd>
          How many quarters later the rebalanced plan reaches the cumulative hours that P6 planned. It shows how far the bulk of the work runs behind, even when the last
          activity still finishes on its P6 date.
        </dd>
        <dt>Capacity needed for target</dt>
        <dd>
          The constant weekly hours needed to finish everything by the target date without working ahead of P6. “P6 hours after target” is work that P6 itself
          schedules after that date; capacity cannot bring it forward.
        </dd>
        <dt>Capacity scenarios</dt>
        <dd>
          The same plan worked out for the Recent and Best 13-week capacity bases, so the range is always visible, with the people-equivalent of each capacity. When check H-08
          finds a counted hull whose history duplicates another counted hull (double counting), a sensitivity row “Excluding duplicate hulls” re-runs the plan without the
          duplicates. High findings of the capacity checks (H-04, H-08, H-14, RB-xx) are shown under the status line.
        </dd>
        <dt>Remaining in P6</dt>
        <dd>600-series teams on the modelled hulls only. The scope note says how many hours other teams (for example 7xx) hold, which the all-team “Remaining hours” elsewhere includes.</dd>
        <dt>Lever ranges</dt>
        <dd>Each lever has an allowed range (shown under it, e.g. margin 0–100 %, capacity factor 10–300 %). A value outside it is flagged “Out of range” and the model is not recalculated until it is fixed.</dd>
        <dt>Trade check</dt>
        <dd>
          The main plan treats all 600s labour as one crew. The trade check shows which trade families cannot keep pace on their own measured capacity; these are the
          crews to grow or relieve.
        </dd>
        <dt>Compare scenarios</dt>
        <dd>Save a scenario (for example capacity factor 110%), then compare 2–4 scenarios side by side: finishes, lag, peak backlog, people gap and a quarter-by-quarter difference table.</dd>
      </dl>
      <h3>How to read the bottlenecks</h3>
      <ul>
        <li>
          <strong>Primary cause</strong> – each trade family is tested in order: “Not enough capacity” (the rate needed to hold its P6 finish is above the best rate it
          has sustained), “Overdue work dated on the data date” (at least half of its backlog is work P6 dates in the first week), “Peak overload (timing)” (the total
          fits, but some quarters are overloaded).
        </li>
        <li>
          <strong>Also contributing</strong> – hours running 15% or more over budget, a crew working below 60% of its proven rate, 30% or more of recent hours going to
          other hulls, or 30% or more of hours with no float.
        </li>
        <li>
          <strong>What to do</strong> – a specific action with numbers: people to add and until when, hours to re-date in P6, or hours to level and by how many quarters.
        </li>
        <li>
          <strong>Teams to watch</strong> – the same reading for individual team codes; a family can look fine while one team inside it is short.
        </li>
      </ul>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <caption>Causes – how each is recognised, confirmed, fixed and prevented</caption>
          <thead>
            <tr>
              <th scope="col">Cause</th>
              <th scope="col">How it is recognised</th>
              <th scope="col">How to confirm</th>
              <th scope="col">Fix now, and prevent next time</th>
            </tr>
          </thead>
          <tbody>
            {CAUSES.map((c) => (
              <tr key={c.cause}>
                <th scope="row">{c.cause}</th>
                <td>{c.recognise}</td>
                <td>{c.confirm}</td>
                <td>{c.fix}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>What to say when presenting the results</h3>
      <ul>
        <li>
          <strong>Capacity is measured, not assumed.</strong> P6 holds no usable production capacity, so capacity comes from hours actually booked: by default the best
          rate sustained for 13 weeks in the last two years, less an allowance for other hulls.
        </li>
        <li>
          <strong>One crew for all 600s labour.</strong> In the main plan, hours are interchangeable between trades. The trade check shows where that is not true.
        </li>
        <li>
          <strong>Quarter 1 is overloaded by P6 data.</strong> P6 dates overdue and out-of-sequence work on the data date, so quarter 1 carries far more hours than can be
          worked. The rebalanced plan spreads it; the lasting fix is to re-date that work in P6.
        </li>
        <li>
          <strong>Not included:</strong> team codes that do not start with 6, assignments with no team code, activity hours with no resource assignment, and remaining
          work on other hulls. All units on 600s assignments are treated as labour hours.
        </li>
      </ul>
      <h3>If something looks wrong</h3>
      <ul>
        <li>“Use each of 1, 2, 3 once” – a priority is used twice; fix the priorities.</li>
        <li>Hours “not scheduled within 12 quarters” – capacity is too low to finish inside the 3-year window; review the capacity levers.</li>
        <li>Read the Data checks tab first: “OK” and “Info” are fine; anything else says what to fix in the P6 data.</li>
      </ul>

      <h2 id="templates">Templates</h2>
      <p>
        Templates are saved definitions – dashboards, reports and charts bound to <strong>semantic field names</strong> (team, isoWeek, planned, actual …), never to
        cells. Applying one on the Templates page opens it on the active data; if a field is missing, a dialog suggests the closest fields by type and name. The
        template carries no data, so after the next upload it simply redraws. The built-in set reproduces the workbooks’ own sheets and charts:
      </p>
      <TemplatesReference />

      <h2 id="exports">Exports, notes and limitations</h2>
      <ul>
        <li>
          <strong>Images</strong> – PNG at 1×, 2× or 3× and SVG (fonts embedded or outlined) for any chart, drawn from the same scene as the screen.
        </li>
        <li>
          <strong>PDF and PowerPoint</strong> – from the report builder; the preview is what prints (page size, margins, headers and footers with data date, report week,
          page numbers and filters). Tables that shrink to fit on the page export as vector tables.
        </li>
        <li>
          <strong>Excel</strong> – the filtered data as a tidy table, optionally with the check register (with source cells) and the rebalancing scenario tables.
        </li>
        <li>Every export records the dataset, data date, filters and app version.</li>
        <li>
          Limitations: physical output (blocks, tonnes, m²) is not in any upload, so the Productivity Report shows earned against worked hours; the Review’s slot audit
          follows the workbook’s column positions unless the slot mode is changed; rebalancing finish dates are a capacity check, not a schedule.
        </li>
      </ul>

      <h2 id="keys">Keyboard shortcuts</h2>
      <ShortcutsReference />

      <h2 id="privacy">Your data</h2>
      <p data-testid="data-location">
        Uploaded files are read in your browser and kept in memory for this tab only. {DATA_LOCATION_NOTE} Nothing from them – no rows, no values computed from
        them – is written to the browser’s storage (local or session storage, IndexedDB, caches, cookies) or sent to the server.
      </p>
      <p>
        The server stores definitions only – charts, chart styles, templates, dashboards, reports, filter sets, threshold profiles, scenarios, team-master edits
        and preferences: configuration, never data. When the server cannot be reached at start-up, definitions are saved in this browser instead. A chart link
        (Explore → Copy link) holds the chart’s configuration and filters, never data; the recipient loads their own file to see the chart. Closing or reloading
        the tab with data loaded or unsaved changes asks for confirmation first.
      </p>
    </article>
  );
}
