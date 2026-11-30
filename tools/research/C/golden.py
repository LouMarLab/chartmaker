"""Build docs/research/golden/rebalance.json from the reference-implementation result.

Every value written here was recomputed from raw P6_Data / P6_History rows and Inputs by
rebalance_ref.run() and matched against the workbook's cached cell value (the `source`
fields name those cells).  Values under `derived_not_in_workbook` are computed with the
workbook's own formulas for input settings the saved workbook does not show (curve modes,
"Not-started work only"); they have no cached cell to compare against.
"""
import copy
import datetime as dt

import rebalance_ref as rr


def iso(s):
    return None if s in (None, '', 0) else rr.to_date(s).date().isoformat()


def clean(v):
    if isinstance(v, float):
        return round(v, 10)
    if isinstance(v, list):
        return [clean(x) for x in v]
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items()}
    return v


def build_golden(R, inp, res):
    qs = R['quarters']
    projects = inp['projects']
    passed = sum(1 for x in res if x[0])
    g = {
        '_about': ('Golden values for the Manhour Rebalancing model, recomputed from raw rows by '
                   'tools/research/C/rebalance_ref.py and matched to the workbook cached values '
                   f'({passed} of {len(res)} cell comparisons passed, tolerance 0.01 h / 1e-9 for ratios). '
                   'Dates are ISO strings; *_serial fields are Excel 1900-system serials.'),
        'workbook': 'Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx',
        'inputs': {
            'source': 'Inputs!B6:N57',
            'projects': [dict(code=p, priority=inp['priorities'][j],
                              milestone=(inp['milestones'][j].date().isoformat()
                                         if isinstance(inp['milestones'][j], dt.datetime) else None))
                         for j, p in enumerate(projects)],
            'margin_method': inp['margin_mode'], 'custom_margin': inp['custom'],
            'historical_floor': inp['floor'], 'historical_cap': inp['cap'], 'apply_margin_to': inp['apply_to'],
            'capacity_basis': inp['cap_basis'], 'manual_capacity': inp['manual'],
            'capacity_factor': inp['factor'], 'reserved_other_hulls': inp['reserve'],
            'std_hours_per_person_week': inp['std'], 'demand_basis': inp['demand_basis'],
            'curve': inp['curve'], 'bell_sigma': inp['sigma'],
            'target_date': inp['target'].date().isoformat(), 'chart_family': inp['chart_fam'],
            'trade_families': [dict(code=c, name=n) for c, n in inp['families']],
            'hulls_counted_in_capacity': [h for h in inp['include'] if h],
            'teams_excluded_from_margin_history': [e for e in inp['excl'] if e],
            'teams_to_watch': [t for t in inp['watch'] if t],
        },
        'derived_inputs': {
            'source': 'Inputs!D9,D16:D18,D26,D30,D32,D33,D38:D40',
            'priority_check': R['prio_check'],
            'historical_overrun_600s': R['hist600'], 'margin_in_use': R['margin600'],
            'apply_all_flag': R['apply_all'], 'capacity_in_use_hrs_week': R['cap_use'],
            'curve_no': R['curve_no'], 'bell_lo': R['bell_lo'], 'bell_hi': R['bell_hi'],
            'data_date': iso(R['data_date']), 'data_date_serial': R['data_date'],
            'plan_start': iso(R['plan_start']), 'plan_start_serial': R['plan_start'],
            'target_quarter_index': R['target_idx'],
        },
        'capacity': {
            'source': 'Capacity!A5:DE51',
            'history_end_week_start': iso(R['hist_end']), 'history_end_serial': R['hist_end'],
            'recent_26_week_avg': R['recent600'], 'best_13_week_avg': R['best600'],
            'best_13_week_window': dict(first_week=iso(R['best600_window_end'] - 84),
                                        last_week=iso(R['best600_window_end'])),
            'capacity_if_recent': R['cap_recent'], 'capacity_if_best': R['cap_best'],
            'capacity_in_use': R['cap_use'], 'capacity_in_use_people': R['cap_people'],
            'other_hulls_now_last_8_weeks': R['other_hulls_now'],
            'weekly': [dict(week=i + 1, start=iso(d), hours=h)
                       for i, (d, h) in enumerate(zip(R['weekly_dates'], R['weekly']))],
            'rolling_13_week_avg': [dict(week=i + 13, end_week=iso(R['weekly_dates'][i + 12]), avg=v)
                                    for i, v in enumerate(R['roll13'])],
            'family_window_ends': [iso(e) for e in R['window_ends']],
            'families': [dict(code=f['code'], name=f['name'], recent_26_week_avg=f['recent'],
                              best_13_week_avg=f['best'], windows=f['wins']) for f in R['families_capacity']],
            'teams': [dict(team=t['team'], family=t['family'], recent_26_week_avg=t['recent'],
                           best_13_week_avg=t['best'], windows=t['windows']) for t in R['teams']],
        },
        'quarters': {
            'source': "'600 Rebalance'!E3:P7,E13:P13",
            'rows': [dict(n=q['n'], label=q['label'], start=iso(q['start']), working_weeks=q['weeks'],
                          next_start=iso(q['next']), capacity_hours=R['capq'][i]) for i, q in enumerate(qs)],
        },
        'planned_demand': {
            'source': "'600 Rebalance'!A9:P14 (demand), E48:Q53 (P6 grid, weights, milestone cap)",
            'total_p6_remaining_600s': R['rem_p6'], 'total_incl_margin': sum(R['totals']),
            'by_project': [dict(project=p, priority=inp['priorities'][j], total=R['totals'][j],
                                p6_finish_date=iso(R['p6_finish'][j]), first_quarter=R['first_q'][j],
                                last_quarter=R['last_q'][j], p6_grid=R['grid'][j], weights=R['weights'][j],
                                by_quarter=R['demand'][j]) for j, p in enumerate(projects)],
            'total_by_quarter': R['dem_tot'], 'variance_by_quarter': R['variance'],
        },
        'rebalanced_plan': {
            'source': "'600 Rebalance'!E17:T22, E30:P46, C24:C25, E36:P37",
            'plan_status': 'OK – plan is current and optimal',
            'by_project': [dict(project=p, scheduled=R['sched'][j], backlog=R['back_by_proj'][j],
                                not_scheduled=R['not_scheduled'][j], finish_quarter_index=R['finish_idx'][j],
                                finish=R['finish_label'][j]) for j, p in enumerate(projects)],
            'total_by_quarter': R['sched_tot'], 'cumulative_planned': R['cum_plan'],
            'cumulative_scheduled': R['cum_sched'], 'backlog': R['backlog'], 'lag_quarters': R['lag'],
            'capacity_needed_row': R['need_row'], 'objective': R['objective'],
        },
        'results_summary': {
            'source': 'Results!A2:L25',
            'header': R['header'], 'data_checks_status': R['checks_status'],
            'remaining_hours_p6': R['rem_p6'], 'margin_applied': R['margin_applied'],
            'remaining_incl_margin': R['rem_incl'], 'capacity_in_use': R['cap_use'],
            'p6_finish': R['p6_finish_label'], 'rebalanced_finish': R['rebalanced_finish_label'],
            'peak_backlog': R['peak_backlog'], 'longest_lag_quarters': R['longest_lag'],
            'capacity_needed_for_target': R['cap_needed'], 'gap_to_target_people': R['gap_people'],
            'p6_hours_after_target': R['p6_after_target'],
            'by_project': [dict(project=p, priority=inp['priorities'][j], remaining_incl_margin=R['totals'][j],
                                p6_finish=rr.qlabel(R['p6_finish'][j]), rebalanced_finish=R['finish_label'][j],
                                change_quarters=R['change_quarters'][j]) for j, p in enumerate(projects)],
            'trade_check': dict(families_behind=R['n_trades_behind'], furthest_behind=R['furthest_behind'],
                                latest_trade_finish=R['latest_trade_finish']),
        },
        'capacity_scenarios': {
            'source': "Results!A22:G25; '600 Rebalance'!A56:P75",
            'solver_plan': dict(capacity=R['cap_use'], finish=dict(zip(projects, R['finish_label'])),
                                longest_lag=R['longest_lag'], peak_backlog=R['peak_backlog']),
            'recent_26_week': dict(capacity=R['scenarios']['recent']['capacity'],
                                   finish=R['scenarios']['recent']['finish'],
                                   longest_lag=R['scenarios']['recent']['longest_lag'],
                                   lag_quarters=R['scenarios']['recent']['lag'],
                                   peak_backlog=R['scenarios']['recent']['peak_backlog'],
                                   scheduled=dict(zip(projects, R['scenarios']['recent']['sched']))),
            'best_13_week': dict(capacity=R['scenarios']['best']['capacity'],
                                 finish=R['scenarios']['best']['finish'],
                                 longest_lag=R['scenarios']['best']['longest_lag'],
                                 lag_quarters=R['scenarios']['best']['lag'],
                                 peak_backlog=R['scenarios']['best']['peak_backlog'],
                                 scheduled=dict(zip(projects, R['scenarios']['best']['sched']))),
        },
        'trades': {
            'source': 'Trades!A5:Z117 (row 6..15 = table, 30..39 A, 43..52 B, 56..65 C, 69..78 D, 82..91 E, 95..104 F, 108..117 G)',
            'columns': {'D': 'Remaining incl. margin (hrs)', 'E': 'Recent 26-week average (hrs/wk)',
                        'F': 'Best 13-week average (hrs/wk)', 'G': 'Capacity used (hrs/wk)', 'H': 'P6 finish',
                        'I': 'Finish at capacity', 'J': 'Longest lag behind P6 (quarters)',
                        'K': 'Peak backlog (hrs)', 'L': 'Result', 'M': 'Rate needed to hold P6 (hrs/wk)',
                        'N': 'Needed ÷ capacity', 'O': 'Peak quarter ÷ capacity',
                        'P': 'Hours dated in the first week',
                        'Q': 'Completed work vs budget (if 5,000+ budget hrs)',
                        'R': 'In-progress work vs budget (if 5,000+ budget hrs)', 'S': 'Crew now vs proven rate',
                        'T': 'Share of recent hours on other hulls', 'U': 'Average float (weeks)',
                        'V': 'Share of hours with no float', 'W': 'Rank score', 'X': 'Severity',
                        'Y': 'Primary cause', 'Z': 'Finish quarter #'},
            'rows': [dict(code=t['code'], name=t['name'], pool=t['pool'],
                          **{k: t[k] for k in 'DEFGHIJKLMNOPQRSTUVWXYZ'},
                          workings=dict(A_planned=t['A'], B_worked=t['B'], C_backlog=t['C'],
                                        D_cum_planned=t['cum_plan'], E_cum_worked=t['cum_worked'],
                                        F_lag=t['lag_row'], G_rate_needed=t['rate_row'],
                                        G_last_p6_quarter=t['last_p6_q']))
                     for t in R['trades']],
            'total_remaining': R['trades_total_D'], 'total_capacity_used': R['trades_total_G'],
        },
        'bottlenecks': {
            'source': 'Bottlenecks!A6:J13 (top table), A66:E73 (chart data), A76:F89 (trade in detail)',
            'top': R['top'],
            'chart_title': R['chart_title'],
            'trade_in_detail': R.get('detail', []),
        },
        'teams_to_watch': {
            'source': 'Bottlenecks!A39:G50; Capacity!A40:AB51',
            'rows': [{k: v for k, v in t.items() if k != 'windows'} for t in R['teams']],
        },
        'data_checks': {
            'source': 'Results!A37:C48',
            'rows': [dict(check=n, value=v, status=s) for n, v, s in R['checks']],
            'summary': R['checks_status'],
        },
    }
    # derived, not in workbook
    p6, hist, _ = rr.load()
    der = {}
    for curve in ('Flat', 'Front-loaded', 'Back-loaded', 'Bell'):
        i2 = copy.deepcopy(inp)
        i2['demand_basis'] = 'Curve'
        i2['curve'] = curve
        R2 = rr.run(p6, hist, i2)
        der['curve_' + curve] = dict(demand=dict(zip(projects, R2['demand'])), objective=R2['objective'],
                                     finish=R2['finish_label'], peak_backlog=R2['peak_backlog'],
                                     longest_lag=R2['longest_lag'], capacity_needed=R2['cap_needed'])
    i3 = copy.deepcopy(inp)
    i3['apply_to'] = 'Not-started work only'
    R3 = rr.run(p6, hist, i3)
    der['not_started_only'] = dict(remaining_incl_margin=R3['rem_incl'], margin_applied=R3['margin_applied'],
                                   demand=dict(zip(projects, R3['demand'])), objective=R3['objective'])
    g['derived_not_in_workbook'] = der
    return clean(g)
