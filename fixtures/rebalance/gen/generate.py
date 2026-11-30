#!/usr/bin/env python3
"""Generate the SYNTHETIC rebalancing fixture and its expected results.

No company data is read or written: the assignment and history rows are made up from a fixed random seed.
Expected values are computed by the workbook reference implementation tools/research/C/rebalance_ref.py
(`run`) and written in the golden-file format of docs/research/golden/rebalance.json (tools/research/C/golden.py
`build_golden`), so the TypeScript test reuses the same comparison code as the real golden test.

Adaptations (nothing is copied; the reference is imported):
  * `rebalance_ref.load` is replaced by a function returning the synthetic rows, because `build_golden` calls it
    to compute the derived (curve / not-started) variants;
  * `rebalanced_plan.plan_status` is rewritten to "UNSCHEDULED" when hours are left unscheduled (build_golden
    always writes the workbook's OK text).

Regenerate (from the repository root; needs only the Python standard library + openpyxl import):

    python3 -I fixtures/rebalance/gen/generate.py

Outputs (committed): fixtures/rebalance/synthetic-data.json,
fixtures/rebalance/synthetic-<variant>.inputs.json and .expected.json for variants base, tight, manual.
"""
import copy
import datetime as dt
import json
import os
import random
import sys

sys.dont_write_bytecode = True  # do not leave __pycache__ in tools/research/C
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'research', 'C'))
import rebalance_ref as rr  # noqa: E402
import golden as gold  # noqa: E402

OUT = os.path.join(ROOT, 'fixtures', 'rebalance')
EPOCH = dt.datetime(1899, 12, 30)


def ser(y, m, d, frac=0.0):
    return float((dt.datetime(y, m, d) - EPOCH).days) + frac


def build_rows():
    rnd = random.Random(20261130)
    data_date = ser(2026, 5, 10)  # Sunday; plan starts Mon 11-May-2026 (Q2 2026)
    plan = data_date + 1
    p6 = []

    def add(proj, team, status, budget, actual, rem, start, fin, flt, dd=data_date):
        p6.append(dict(project=proj, status=status, team=team, budgetHrs=budget, actualHrs=actual,
                       remainingHrs=rem, remainingStart=start, remainingFinish=fin, totalFloatHrs=flt,
                       dataDate=dd))

    projects = ['P.001', 'P.002', 'p.003']  # p.003 is lower case in the data (inputs say P.003)
    teams = ['611', '612', '6100', '621', '622', '641', '642']  # 651 has history but no remaining work
    for proj in projects:
        for k in range(60):
            team = rnd.choice(teams)
            status = rnd.choice(['Not Started', 'Not Started', 'In Progress', 'Completed'])
            budget = round(rnd.uniform(50, 4000), 2)
            if status == 'Completed':
                add(proj, team, status, budget, round(budget * rnd.uniform(0.8, 1.5), 2), 0.0, None, None, None)
                continue
            actual = 0.0 if status == 'Not Started' else round(budget * rnd.uniform(0.1, 0.9), 2)
            rem = round(budget * rnd.uniform(0.3, 1.2), 3)
            kind = rnd.random()
            if kind < 0.15:  # overdue work stacked on the data date (first week)
                s = plan + 0.25
                f = plan + rnd.choice([0, 1, 3]) + 0.6041667
            elif kind < 0.25:  # zero-duration later
                s = plan + rnd.randint(10, 400) + 0.25
                f = s + 0.35
            elif kind < 0.3:  # runs beyond quarter 12 (open-ended last quarter)
                s = plan + rnd.randint(900, 1000) + 0.25
                f = s + rnd.randint(100, 400) + 0.35
            else:
                s = plan + rnd.randint(0, 700) + 0.25
                f = s + rnd.randint(5, 250) + 0.35
            flt = None if rnd.random() < 0.1 else round(rnd.uniform(-200, 900), 1)
            add(proj, team, status, budget, actual, rem, s, f, flt)
    # rows the model must ignore or flag
    add('P.001', '701', 'Not Started', 500, 0, 450, plan + 30.25, plan + 60.6, 100)     # non-600s team
    add('X.999', '611', 'Not Started', 300, 0, 280, plan + 40.25, plan + 90.6, 100)     # project not listed
    add('P.002', '671', 'Not Started', 200, 0, 190, plan + 50.25, plan + 80.6, 100)     # family not listed
    add('P.002', '607', 'Completed', 1000, 3000, 0, None, None, None)                   # back-charge team
    add('P.001', '631', 'Not Started', 800, 0, 900, plan + 20.25, plan + 200.6, 0)      # family with no history
    add('P.002', '612', 'In Progress', 400, 100, 0, plan + 3.25, plan + 4.6, 50)         # rem 0
    add('P.001', '611', 'Not Started', 100, 0, 120, plan + 10.25, plan + 40.6, 10, dd=data_date - 7)  # older data date

    hist = []
    hist_end = data_date + 1 + 14  # 3 periods after the data date (Mon)
    counted = ['P.001', 'P.002', 'OLD.1']
    for i in range(112):
        wk = hist_end - 7 * i
        if i == 40:
            continue  # missing period -> zero week
        for proj in counted + ['COPY.1']:
            for team in ['611', '612', '6100', '621', '622', '641', '642', '651', '701']:
                if rnd.random() < 0.35:
                    continue
                base = {'611': 900, '612': 500, '6100': 40, '621': 700, '622': 300, '641': 800,
                        '642': 400, '651': 600, '701': 200}[team]
                if proj == 'OLD.1' and i < 60:
                    continue  # finished hull
                hrs = round(base * rnd.uniform(0.2, 1.6) * (1.5 if 50 <= i <= 62 else 1.0), 2)
                hist.append(dict(project=proj, periodStart=wk, team=team, actualHrs=hrs))
    hist.append(dict(project='P.001', periodStart=hist_end - 7 * 20, team='611', actualHrs=-1500.0))  # correction
    hist.append(dict(project='P.002', periodStart=hist_end - 7 * 30, team='641', actualHrs=-250.0))
    hist.append(dict(project='P.001', periodStart=hist_end - 7 * 10 + 2, team='621', actualHrs=333.0))  # Wednesday
    hist.append(dict(project='p.002', periodStart=hist_end - 7 * 5, team='612', actualHrs=77.0))  # lower-case hull
    return p6, hist


def py_rows(p6, hist):
    z = lambda v: 0.0 if v is None else float(v)  # noqa: E731
    a = [dict(proj=r['project'], status=r['status'], team=r['team'], budget=z(r['budgetHrs']),
              actual=z(r['actualHrs']), rem=z(r['remainingHrs']), start=z(r['remainingStart']),
              fin=z(r['remainingFinish']), flt=z(r['totalFloatHrs']), dd=z(r['dataDate'])) for r in p6]
    h = [dict(proj=r['project'], start=r['periodStart'], team=r['team'], hrs=z(r['actualHrs'])) for r in hist]
    return a, h


FAMILIES = [('61', 'Alpha'), ('62', 'Beta'), ('', ''), ('63', 'Gamma'), ('64', 'Delta'), ('65', 'Epsilon')]

VARIANTS = {
    'base': dict(
        projects=['P.001', 'P.002', 'P.003'], priorities=[2, 1, 3],
        milestones=[dt.datetime(2027, 6, 15), None, dt.datetime(2026, 12, 1)],
        margin_mode='Blend', custom=0.1, floor=0.0, cap=0.4, apply_to='All remaining work',
        cap_basis='Best 13-week average', manual=None, factor=1.1, reserve=500.0, std=40.0,
        demand_basis='P6 dates', curve='Bell', sigma=0.2, target=dt.datetime(2027, 8, 31), chart_fam='62',
        families=FAMILIES, include=['P.001', 'P.002', 'OLD.1', ''],
        excl=['607', '', '655'], watch=['611', '612', '621', '', '641', '699', '6100', '631'],
    ),
    'tight': dict(
        projects=['P.001', 'P.002', 'P.003'], priorities=[3, 1, 2],
        milestones=[None, dt.datetime(2027, 3, 31), None],
        margin_mode='Historical', custom=0.15, floor=0.05, cap=0.3, apply_to='Not-started work only',
        cap_basis='Recent 26-week average', manual=None, factor=0.2, reserve=300.0, std=38.0,
        demand_basis='Curve', curve='Bell', sigma=0.3, target=dt.datetime(2031, 1, 31), chart_fam='63',
        families=FAMILIES, include=['P.001', 'P.002', 'OLD.1'],
        excl=['607'], watch=['611', '622', '642', '651'],
    ),
    'manual': dict(
        projects=['P.001', 'P.002', 'P.003'], priorities=[1, 2, 3],
        milestones=[dt.datetime(2026, 9, 30), dt.datetime(2027, 12, 31), dt.datetime(2028, 6, 30)],
        margin_mode='Custom', custom=0.2, floor=0.5, cap=0.3, apply_to='All remaining work',
        cap_basis='Manual', manual=9000.0, factor=1.3, reserve=800.0, std=40.0,
        demand_basis='Curve', curve='Front-loaded', sigma=0.2, target=dt.datetime(2025, 1, 15), chart_fam='99',
        families=FAMILIES, include=['P.001', 'OLD.1'],
        excl=[], watch=['611', '612', '621', '622', '641', '642'],
    ),
}

ENUMS = {
    'margin': {'Historical': 'historical', 'Custom': 'custom', 'Blend': 'blend'},
    'apply': {'All remaining work': 'allRemaining', 'Not-started work only': 'notStartedOnly'},
    'basis': {'Best 13-week average': 'best13', 'Recent 26-week average': 'recent26', 'Manual': 'manual'},
    'demand': {'P6 dates': 'p6Dates', 'Curve': 'curve'},
    'curve': {'Flat': 'flat', 'Front-loaded': 'frontLoaded', 'Back-loaded': 'backLoaded', 'Bell': 'bell'},
}


def to_scenario(inp):
    """Reference-implementation inputs -> ScenarioInputs JSON (packages/contracts)."""
    return {
        'version': 1,
        'projects': [dict(code=p, priority=inp['priorities'][j],
                          milestone=(inp['milestones'][j].date().isoformat() if inp['milestones'][j] else None))
                     for j, p in enumerate(inp['projects'])],
        'margin': dict(method=ENUMS['margin'][inp['margin_mode']], custom=inp['custom'],
                       historicalFloor=inp['floor'], historicalCap=inp['cap'],
                       applyTo=ENUMS['apply'][inp['apply_to']]),
        'capacity': dict(basis=ENUMS['basis'][inp['cap_basis']], manualHrsPerWeek=inp['manual'],
                         factor=inp['factor'], reservedForOtherHulls=inp['reserve'],
                         stdHoursPerPersonWeek=inp['std']),
        'demand': dict(basis=ENUMS['demand'][inp['demand_basis']], curve=ENUMS['curve'][inp['curve']],
                       bellSigma=inp['sigma']),
        'targetDate': inp['target'].date().isoformat(),
        'chartFamily': inp['chart_fam'],
        'lists': dict(tradeFamilies=[dict(code=c, name=n) for c, n in inp['families']],
                      countedHulls=inp['include'], marginExcludedTeams=inp['excl'], teamsToWatch=inp['watch']),
    }


def main():
    p6, hist = build_rows()
    a, h = py_rows(p6, hist)
    with open(os.path.join(OUT, 'synthetic-data.json'), 'w', encoding='utf-8') as fh:
        # one row per line keeps the file small and diff-friendly
        fh.write('{"_about": "SYNTHETIC data generated by fixtures/rebalance/gen/generate.py (no company data).",\n')
        for key, rows in (('assignments', p6), ('history', hist)):
            fh.write(f' "{key}": [\n')
            fh.write(',\n'.join('  ' + json.dumps(r, separators=(',', ':')) for r in rows))
            fh.write('\n ]' + (',\n' if key == 'assignments' else '\n'))
        fh.write('}\n')
    for name, inp in VARIANTS.items():
        inp = copy.deepcopy(inp)
        R = rr.run(a, h, inp)
        rr.load = lambda inp=inp: (a, h, inp)  # build_golden recomputes derived variants via load()
        g = gold.build_golden(R, inp, [])
        g['_about'] = (f'Expected results for the SYNTHETIC fixture, variant "{name}", computed by '
                       'tools/research/C/rebalance_ref.py via fixtures/rebalance/gen/generate.py.')
        g['workbook'] = None
        if sum(R['not_scheduled']) > 0.5:
            g['rebalanced_plan']['plan_status'] = 'UNSCHEDULED'
        with open(os.path.join(OUT, f'synthetic-{name}.inputs.json'), 'w', encoding='utf-8') as fh:
            json.dump(to_scenario(inp), fh, indent=1)
        with open(os.path.join(OUT, f'synthetic-{name}.expected.json'), 'w', encoding='utf-8') as fh:
            json.dump(g, fh, indent=1, ensure_ascii=False)
        print(name, 'objective', round(R['objective'], 4), 'unscheduled', round(sum(R['not_scheduled']), 2),
              'finish', R['finish_label'], 'checks', R['checks_status'])


if __name__ == '__main__':
    main()
