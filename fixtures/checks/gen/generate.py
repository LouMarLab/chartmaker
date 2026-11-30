#!/usr/bin/env python3
"""Generate the SYNTHETIC check fixtures and their expected results (twins of the golden tests).

No company data is read or written. The Planned vs Actual blocks are designed by hand (one workstream per rating
rule and boundary); the P6 assignment / history rows come from a fixed random seed. Expected values are computed
by the research reference implementations, imported unchanged:

  * tools/research/A/review_rederive.py – `workstream_metrics`, `compute` (the 610-690 Review re-derivation that
    reproduces all 62 workbook ratings and the 54-row negative-pair register);
  * tools/research/B/analyze.py – `checks_assign`, `checks_hist` (the P6 / history check counts of
    docs/research/golden/p6-profile.json).

Regenerate from the repository root (Python 3 with pandas and openpyxl, as for the research scripts):

    python3 -I fixtures/checks/gen/generate.py

Outputs (committed): fixtures/checks/pva-synthetic.json, fixtures/checks/p6-synthetic.json.
"""
import json
import math
import os
import random
import sys

sys.dont_write_bytecode = True
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'research', 'A'))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'research', 'B'))
import review_rederive as rr  # noqa: E402
import analyze as an  # noqa: E402
import pandas as pd  # noqa: E402

OUT = os.path.join(ROOT, 'fixtures', 'checks')
SCODES = ['S036', 'S037', 'S040', 'S041', 'S042']
NPOS = 52


def colname(c):
    s = ''
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


# ---------------------------------------------------------------------------------------------------- PvA blocks
def series(n, p, a, start=1):
    """{position: (planned, actual)} for positions start .. start + n - 1."""
    return {start + i: (p, a) for i in range(n)}


def spec(code, title, slots, scode='S040'):
    return {'code': code, 'title': f'{code} - {title}', 'slots': {scode: slots}}


def designed():
    s612 = series(43, 10, 10)                       # Good: recent slots 40–43 present, spike 10/430
    s613 = {**series(20, 10, 10), 21: (-5, 3)}      # Review: one negative pair (Planned only)
    s614 = {**series(19, 10, 10), 20: (0, 10)}      # Good at the boundary: zero-Planned share exactly 5 %
    s615 = {**series(15, 10, 10), **series(5, 0, 10, 16)}  # High review: zero-Planned 25 %
    s616 = {p: (95 if p == 14 else 5, 10) for p in range(1, 21)}  # Review: spike share exactly 50 %
    s617 = {**series(12, 10, 10), 5: (10, None)}    # High review: one-sided blank
    s618 = {p: (10, 10) for p in range(1, 13) if p != 6}  # High review: internal gap at 6
    s619 = {**series(12, 10, 10), 7: ('#N/A', 10)}  # High review: non-numeric
    s652 = series(20, 0, 0)                         # No evidence: all zero
    s658 = {}                                       # No evidence: every slot blank
    s657 = {14: (864, 0)}                           # Insufficient (precedes High review: spike 100 %)
    s669 = {25: (0, 248)}                           # Insufficient: 1 active pair
    s655 = {**series(12, 0, 50), 13: (100, 1)}      # High review: zero-Planned 99.8 %
    s693 = series(15, 0, 100)                       # Not comparable (would be High review)
    s697 = series(12, 10, 20)                       # Not comparable
    s699 = series(4, 1, 1)                          # Insufficient: 4 active pairs
    s692 = {**series(12, 10, 10), 13: (-1, -1)}     # Review: two-sided reversal
    s671 = {**series(30, 20, 10), **series(4, 2, 10, 40)}  # High review: internal gaps 31–39; recent 40–43 0.2
    return {
        '610': [spec('612', 'General Services', s612), spec('613', 'Deckhouse Outfitting', s613),
                spec('614', 'Accommodation Electrical', s614), spec('615', 'Electrical Outfitting', s615),
                spec('616', 'E/R & Machinery Outfitting', s616), spec('617', 'Accommodations Outfitting Testing', s617),
                spec('618', 'E/R & Machinery Final Outfitting', s618), spec('619', 'Outfitting Testing', s619)],
        '650': [spec('652', 'Hull Erection Welding 1', s652), spec('658', 'Hull Erection 2nd Shift', s658),
                spec('657', 'Hull Erection Welding', s657), spec('669', 'T&M Turnkey Work', s669),
                spec('655', "DCN's & RW", s655, 'S036')],
        '670': [spec('671', 'Paint Hall', s671)],
        '690': [spec('693', 'Logistics & Transportation', s693), spec('697', 'Rigging & Transportation', s697),
                spec('699', 'Production Operations', s699), spec('692', 'CCOT/WBT Cleaning', s692)],
        '700': [spec('711', 'Fixed Price Contract', {p: (50, None) for p in range(1, 6)})],
    }


def build_blocks(sheets):
    B = {sh: [] for sh in ['610', '620', '630', '640', '650', '660', '670', '680', '690', '700']}
    rows = []
    for sh, specs in sheets.items():
        for bi, sp in enumerate(specs):
            hr = 4 + 15 * bi
            labels = [f'Week {p}' for p in range(1, NPOS + 1)]
            body = []
            for si, sc in enumerate(SCODES):
                prow, arow = hr + 1 + 2 * si, hr + 2 + 2 * si
                vals = sp['slots'].get(sc, {})
                pv = [vals.get(p, (None, None))[0] for p in range(1, NPOS + 1)]
                av = [vals.get(p, (None, None))[1] for p in range(1, NPOS + 1)]
                body.append({'row': prow, 'b': sc, 'c': 'Planned', 'values': pv, 'beyond_header': {}})
                body.append({'row': arow, 'b': None, 'c': 'Actual', 'values': av, 'beyond_header': {}})
                for p in range(1, NPOS + 1):
                    rows.append({'sheet': sh, 'team': sp['code'], 'title': sp['title'], 'hull': sc, 'position': p,
                                 'report': p, 'planned': pv[p - 1], 'actual': av[p - 1], 'row': prow})
            B[sh].append({'sheet': sh, 'header_row': hr, 'title': sp['title'], 'kind': 'Weekly Direct',
                          'code': sp['code'], 'all_tables': False, 'labels': labels, 'ncols': NPOS,
                          'first_col': 'D', 'last_col': colname(3 + NPOS), 'rows': body})
    return B, rows


def pva_fixture():
    B, rows = build_blocks(designed())
    res = rr.compute(B, 'workbook')
    ratings = {f"{m['sheet']}:{m['code']}": m['rating'] for m in res['WS']}
    o = res['overall']
    return {
        'description': 'Synthetic Planned vs Actual blocks (one workstream per rating rule / boundary); expected '
                       'values from tools/research/A/review_rederive.py (workbook slot mode).',
        'rows': rows,
        'expected': {
            'ratings': ratings,
            'ratingCounts': {k: sum(1 for v in ratings.values() if v == k) for k in sorted(set(ratings.values()))},
            'register': [{'cells': n['cells'], 'classification': n['classification'], 'planned': n['planned'],
                          'actual': n['actual']} for n in res['NEG']],
            'overall': {k: o[k] for k in ('workstreams', 'slots', 'planned', 'worked', 'ratio', 'recent_planned',
                                          'recent_worked', 'recent_ratio', 'spike_planned', 'spike_share_of_planned',
                                          'ex_spike_ratio', 'timing_text_expected', 'negative_pairs', 'active_pairs')},
            'audit': res['audit'],
            'perSheet': [{k: s[k] for k in ('sheet', 'workstreams', 'planned', 'worked', 'negative_pairs', 'active_teams')}
                         for s in res['SH'] if s['workstreams']],
            'workstreams': [{k: m[k] for k in ('sheet', 'code', 'planned', 'worked', 'zero_planned_worked_pct', 'spike_pct',
                                               'negative_pairs', 'active_pairs', 'rating')} for m in res['WS']],
        },
    }


# ---------------------------------------------------------------------------------------------------- P6 tables
DD = 46341.0  # 15 Nov 2026
PS = DD + 1


def p6_fixture():
    rnd = random.Random(20261130)
    teams = ['612', '613', '618', '6100', '631', '651', '655', '607', '671', '693', '711', '745']
    projects = ['S.040', 'S.041', 'S.042']
    asg = []
    tid = 1000
    for i in range(400):
        team = rnd.choice(teams)
        status = rnd.choice(['Not Started', 'Not Started', 'In Progress', 'Completed'])
        budget = rnd.choice([0, 0, 8, 40, 120, 400, 1200, 3000])
        actual = 0.0 if status == 'Not Started' else round(budget * rnd.uniform(0.2, 1.6), 2)
        remaining = 0.0 if status == 'Completed' else round(max(0.0, budget - actual) * rnd.choice([0, 1, 1, 1.3]), 2)
        if status == 'In Progress' and rnd.random() < 0.1:
            remaining = 0.0
        ps_ = PS + rnd.randint(-300, 200) + 0.25
        pf = ps_ + rnd.randint(0, 60) + 0.354167
        rs = rf = None
        if status != 'Completed':
            rs = rnd.choice([PS + 0.25, PS + rnd.randint(1, 300) + 0.25])
            rf = rs if rnd.random() < 0.1 else rs + rnd.randint(0, 120) + rnd.choice([0.354167, 0.55])
        as_ = None if status == 'Not Started' else DD - rnd.randint(1, 400)
        af = DD - rnd.randint(0, 30) if status == 'Completed' else None
        if status == 'Completed' and rnd.random() < 0.05:
            af = DD + 30
        tf = None if status == 'Completed' else rnd.choice([-80, 0, 40, 200, 800])
        dept = an.expected_dept(team)
        if rnd.random() < 0.05:
            dept = rnd.choice([None, '6600', '7100'])
        tid += 1
        asg.append({
            'Project': rnd.choice(projects), 'task_id': tid if rnd.random() > 0.05 else tid - 1, 'taskrsrc_id': 5000 + i,
            'Activity ID': f'A{tid}', 'Activity Name': f'Work {tid} [{dept or "6100"}]' if rnd.random() < 0.3 else f'Work {tid}',
            'Status': status, 'Activity Type': 'TT_Task', 'WBS': 'S.040.07.BLK.DCNS.001.02', 'Team': team,
            'Department': dept, 'Location': None, 'Resource ID': team if rnd.random() > 0.1 else rnd.choice(['610', '300', '617']),
            'Role': None, 'Budget Hrs': float(budget), 'Actual Hrs': float(actual), 'Remaining Hrs': float(remaining),
            'Planned Start': ps_, 'Planned Finish': pf, 'Actual Start': as_, 'Actual Finish': af,
            'Remaining Start': rs, 'Remaining Finish': rf, 'Early Start': rs, 'Early Finish': rf, 'Late Finish': rf,
            'Total Float Hrs': tf, 'Calendar Hrs/Week': 48.0 if team == '671' else 40.0, 'Data Date': DD,
        })
    hist = []
    hist_projects = ['S.040', 'S.041', 'S.042', 'S.038', 'S.040aa-1', 'S.041-1']
    first = PS - 7 * 120
    for w in range(124):
        if w in (30, 77):
            continue  # two missing weeks
        start = first + 7 * w
        for proj in hist_projects:
            for team in ['612', '618', '6100', '651', '671', '711']:
                if rnd.random() < 0.35:
                    continue
                hrs = round(rnd.uniform(-30, 400) if rnd.random() > 0.03 else -rnd.uniform(100, 9000), 2)
                if rnd.random() < 0.02:
                    hrs = round(rnd.uniform(3000, 6000), 2)
                if rnd.random() < 0.02:
                    hrs = 0.0
                hist.append({'Project': proj, 'Project Group': 'In Scope' if proj in projects else 'Other Project',
                             'Period Name': None, 'Period Start': start, 'Period End': start + 6, 'Team': team,
                             'Actual Hrs': hrs, 'Activities Worked': rnd.randint(1, 30)})
    # T.120 duplicates S.040 exactly (both counted → H-08 High)
    hist += [dict(r, Project='T.120', **{'Project Group': 'Other Project'}) for r in hist if r['Project'] == 'S.040']
    for r in hist:
        r['Period Name'] = an.iso(r['Period Start'])
    adf = pd.DataFrame(asg)
    hdf = pd.DataFrame(hist)
    ca = an.checks_assign(adf, hdf)
    ch = an.checks_hist(hdf, DD)

    def asg_in(r):
        def n(v):
            return None if v is None or (isinstance(v, float) and math.isnan(v)) else v
        return {'project': r['Project'], 'status': r['Status'], 'team': r['Team'], 'taskId': r['task_id'],
                'taskrsrcId': r['taskrsrc_id'], 'activityId': r['Activity ID'], 'activityName': r['Activity Name'],
                'wbs': r['WBS'], 'department': n(r['Department']), 'resourceId': r['Resource ID'],
                'budgetHrs': r['Budget Hrs'], 'actualHrs': r['Actual Hrs'], 'remainingHrs': r['Remaining Hrs'],
                'plannedStart': r['Planned Start'], 'plannedFinish': r['Planned Finish'], 'actualStart': n(r['Actual Start']),
                'actualFinish': n(r['Actual Finish']), 'remainingStart': n(r['Remaining Start']),
                'remainingFinish': n(r['Remaining Finish']), 'earlyStart': n(r['Early Start']), 'earlyFinish': n(r['Early Finish']),
                'lateFinish': n(r['Late Finish']), 'totalFloatHrs': n(r['Total Float Hrs']),
                'calendarHrsPerWeek': r['Calendar Hrs/Week'], 'dataDate': r['Data Date']}

    def hist_in(r):
        return {'project': r['Project'], 'projectGroup': r['Project Group'], 'periodStart': r['Period Start'],
                'periodEnd': r['Period End'], 'periodName': r['Period Name'], 'team': r['Team'],
                'actualHrs': r['Actual Hrs'], 'activitiesWorked': r['Activities Worked']}

    p01 = ca['P6-01']
    return {
        'description': 'Synthetic P6 assignments / history (seeded); expected values from tools/research/B/analyze.py.',
        'assignments': [asg_in(r) for r in asg],
        'history': [hist_in(r) for r in hist],
        'expected': {
            'P6-01': {'aPlusRNeB': p01['actualPlusRemainingNotEqualBudget']['rows'], 'overRows': p01['over']['rows'],
                      'underRows': p01['under']['rows'], 'growthHighRows': p01['growthGE15pct_budgetGT0']['rows'],
                      'historicalOverrun': p01['historicalOverrun_completed6xx_excl607_655']},
            'P6-04': ca['P6-04_zeroBudget']['withActualOrRemaining']['rows'],
            'P6-05': ca['P6-05_inProgressZeroRemaining']['rows'],
            'P6-06': ca['P6-06_remainingZeroDuration']['remainingGT0_RSequalsRF']['rows'],
            'P6-06-sameDay': ca['P6-06_remainingZeroDuration']['remainingGT0_sameCalendarDay']['rows'],
            'P6-07': {'share': ca['P6-07_overdueStacked']['share_RFbeforePlanStartPlus7'],
                      'review': ca['P6-07_overdueStacked']['teamsByBand_RFdef']['gt15pct_Review'],
                      'info': ca['P6-07_overdueStacked']['teamsByBand_RFdef']['gt5pct_Info'],
                      'overdueRows': ca['P6-07_overdueStacked']['rows_RSonPlanStartDay_allTeams']},
            'P6-09': {'rows': ca['P6-09_float']['zeroOrNegativeFloat']['rows'], 'teams': ca['P6-09_float']['teamsGE30pctNoFloat']},
            'P6-10': ca['P6-10_actualDates']['actualFinishAfterDataDate']['rows'],
            'P6-12': ca['P6-12_team']['notStartingWith6']['rows'],
            'P6-13': {'teamVsResource': ca['P6-13_mismatch']['teamVsResource']['rows'],
                      'department': ca['P6-13_mismatch']['teamVsDepartment']['rows']},
            'P6-16': ca['P6-16_calendarNot40']['rows'],
            'P6-17': ca['P6-17_backCharge607_655']['rows'],
            'P6-18': {'rows': ca['P6-18_slippage']['rowsWithRemaining'], 'later': ca['P6-18_slippage']['slipGT0days'],
                      'earlier': ca['P6-18_slippage']['slipLT0days']},
            'P6-19': ca['P6-19_largest']['rows'],
            'P6-21': {'teams': ca['P6-21_rateNeededVsRecent']['teams'],
                      'needAboveRecent': len(ca['P6-21_rateNeededVsRecent']['needGTrecent']),
                      'needAboveMultiple': len(ca['P6-21_rateNeededVsRecent']['needGT1_5xRecent']),
                      'noRecentHistory': len(ca['P6-21_rateNeededVsRecent']['noRecentHistory'])},
            'H-01': {'rows': ch['H-01_negative']['rows'], 'rows6': ch['H-01_negative']['rows6'],
                     'countedRows': ch['H-01_negative']['countedHulls']['rows'], 'zeroHourRows': ch['H-01_negative']['zeroHourRows']},
            'H-02': {'periods': len(ch['H-02_afterDataDate']['periods']), 'rows': ch['H-02_afterDataDate']['rows']},
            'H-03': {'missing': ch['H-03_calendar']['missingWeeks']},
            'H-04': {'hours6_last26': ch['H-04_notCounted']['hours6_last26']},
            'H-05': ch['H-05_spikeReversal'],
            'H-06': {'rows': ch['H-06_rollupCodes']['rows']},
            'H-07': {'outliers': ch['H-07_hoursPerActivity']['outliers_logModZ_gt3_5_perTeam']},
        },
    }


def main():
    for name, data in (('pva-synthetic.json', pva_fixture()), ('p6-synthetic.json', p6_fixture())):
        with open(os.path.join(OUT, name), 'w') as f:
            json.dump(data, f, separators=(',', ':'), default=float)
            f.write('\n')
        print('wrote', name)


if __name__ == '__main__':
    main()
