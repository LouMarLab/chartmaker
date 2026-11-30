#!/usr/bin/env python3
"""Reference implementation of the Manhour Rebalancing workbook model.

Reads ONLY the raw tables (P6_Data, P6_History) and the Inputs sheet values,
recomputes every model output from scratch (no cached formula results are used
for the calculation), then compares each output with the workbook's cached
value and prints a pass/fail table.

Usage (run from the repository root; sample-data is read by relative path):

    python3 -I tools/research/C/rebalance_ref.py                # compare
    python3 -I tools/research/C/rebalance_ref.py --write-golden # also write
                                       docs/research/golden/rebalance.json
    python3 -I tools/research/C/rebalance_ref.py --lp           # LP cross-check (scipy)

Excel semantics reproduced on purpose (see docs/research/C-rebalancing.md):
  * dates are Excel serial numbers (1900 system, epoch 1899-12-30); blank = 0
  * INT() floors serials (drops the time of day)
  * string "=" comparisons, MATCH and SUMIFS are case-insensitive
  * SUMIFS "6*" wildcard only matches TEXT cells (team codes are text)
  * TEXT(x,"#,##0") / "0%" / "0.0" round half away from zero
"""
import datetime as dt
import json
import math
import os
import sys
from collections import defaultdict

import openpyxl

WB_PATH = os.path.join('sample-data', 'Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx')
GOLDEN_PATH = os.path.join('docs', 'research', 'golden', 'rebalance.json')
EPOCH = dt.datetime(1899, 12, 30)
NQ = 12
MAXDATE = 2958465  # DATE(9999,12,31)
TOL = 0.01


# ----------------------------------------------------------------- helpers
def ser(v):
    """Excel serial of a cell value (blank -> 0, as Excel arithmetic does)."""
    if v is None or v == '':
        return 0.0
    if isinstance(v, dt.datetime):
        return (v - EPOCH).total_seconds() / 86400.0
    if isinstance(v, dt.date):
        return float((dt.datetime(v.year, v.month, v.day) - EPOCH).days)
    return float(v)


def to_date(s):
    return EPOCH + dt.timedelta(days=int(math.floor(s)))


def date_ser(y, m, d):
    return float((dt.datetime(y, m, d) - EPOCH).days)


def edate(s, n):
    d = to_date(s)
    m0 = d.year * 12 + (d.month - 1) + n
    y, m = divmod(m0, 12)
    m += 1
    last = (dt.datetime(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day
    return date_ser(y, m, min(d.day, last))


def eomonth(s, n=0):
    d = to_date(s)
    m0 = d.year * 12 + (d.month - 1) + n + 1
    y, m = divmod(m0, 12)
    return date_ser(y, m + 1, 1) - 1


def networkdays(a, b):
    a, b = int(math.floor(a)), int(math.floor(b))
    if a > b:
        return -networkdays(b, a)
    n = 0
    for x in range(a, b + 1):
        if to_date(x).weekday() < 5:
            n += 1
    return n


def qlabel(s):
    d = to_date(s)
    return f"Q{(d.month - 1) // 3 + 1} {d.year}"


def round_half_away(x, nd=0):
    f = 10 ** nd
    return math.copysign(math.floor(abs(x) * f + 0.5), x) / f


def t_int(x):  # TEXT(x,"#,##0")
    v = int(round_half_away(x))
    return f"{v:,}"


def t_pct(x):  # TEXT(x,"0%")
    return f"{int(round_half_away(x * 100))}%"


def t_1(x):  # TEXT(x,"0.0")
    return f"{round_half_away(x, 1):.1f}"


def roundup(x):  # ROUNDUP(x,0): away from zero
    return math.copysign(math.ceil(abs(x) - 1e-12), x)


def norm_cdf(x):  # NORMSDIST
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def ieq(a, b):
    return str(a).lower() == str(b).lower()


# ------------------------------------------------------------- data loading
def load(path=WB_PATH):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    p6 = []
    for r in wb['P6_Data'].iter_rows(min_row=2, values_only=True):
        if r[0] is None:
            continue
        p6.append(dict(
            proj=str(r[0]), status=r[5], team=('' if r[8] is None else str(r[8])),
            budget=float(r[13] or 0), actual=float(r[14] or 0), rem=float(r[15] or 0),
            start=ser(r[20]), fin=ser(r[21]), flt=float(r[25] or 0), dd=ser(r[27])))
    hist = []
    for r in wb['P6_History'].iter_rows(min_row=2, values_only=True):
        if r[0] is None:
            continue
        hist.append(dict(proj=str(r[0]), start=ser(r[3]), team=('' if r[5] is None else str(r[5])),
                         hrs=float(r[6] or 0)))
    ws = wb['Inputs']
    cells = {}
    for row in ws.iter_rows(min_row=1, max_row=60, min_col=1, max_col=14):
        for c in row:
            if c.value is not None and hasattr(c, 'coordinate'):
                cells[c.coordinate] = c.value
    g = cells.get

    def txt(v):
        return '' if v is None else str(v)

    inp = dict(
        projects=[txt(g(f'B{r}')) for r in (6, 7, 8)],
        priorities=[g(f'C{r}') for r in (6, 7, 8)],
        milestones=[g(f'D{r}') for r in (6, 7, 8)],
        margin_mode=g('C12'), custom=float(g('C13') or 0), floor=float(g('C14') or 0),
        cap=float(g('C15') or 0), apply_to=g('C16'),
        cap_basis=g('C21'), manual=g('C22'), factor=float(g('C23') or 0),
        reserve=float(g('C24') or 0), std=float(g('C25') or 0),
        demand_basis=g('C29'), curve=g('C30'), sigma=float(g('C31') or 0),
        target=g('C36'), chart_fam=txt(g('C37')),
        families=[(txt(g(f'B{r}')), txt(g(f'C{r}'))) for r in range(44, 54)],
        include=[txt(g(f'H{r}')) for r in range(44, 58)],
        excl=[txt(g(f'J{r}')) for r in range(44, 50)],
        watch=[txt(g(f'M{r}')) for r in range(44, 56)],
    )
    return p6, hist, inp


# --------------------------------------------------------------- the model
def quarters(plan_start):
    d = to_date(plan_start)
    q1 = date_ser(d.year, ((d.month - 1) // 3) * 3 + 1, 1)
    qs = []
    s = q1
    for i in range(NQ):
        nxt = edate(s, 3)
        weeks = networkdays(max(s, plan_start), nxt - 1) / 5.0
        qs.append(dict(n=i + 1, start=s, label=qlabel(s), weeks=weeks,
                       next=(MAXDATE if i == NQ - 1 else nxt)))
        s = nxt
    return qs


def spread_row(start, fin, cap, qs):
    """Calendar-day share of [INT(min(start,cap)), INT(min(fin,cap))] (inclusive) per quarter."""
    s = math.floor(min(start, cap))
    f = math.floor(min(fin, cap))
    dur = f + 1 - s
    out = []
    for q in qs:
        ov = (min(f + 1, q['next']) - max(s, q['start']))
        ov = (ov + abs(ov)) / 2  # max(0, ov) as the workbook writes it
        out.append(ov / dur)
    return out


def greedy(demand_rows, caps):
    """Priority-order greedy fill. demand_rows in priority order; caps per quarter."""
    n = len(demand_rows)
    sched = [[0.0] * NQ for _ in range(n)]
    back = [[0.0] * NQ for _ in range(n)]
    for q in range(NQ):
        left = max(0.0, caps[q])
        for j in range(n):
            prev = back[j][q - 1] if q else 0.0
            take = min(left, prev + demand_rows[j][q])
            # workbook: MIN(MAX(0,cap - earlier rows), backlog + demand)
            sched[j][q] = take
            back[j][q] = prev + demand_rows[j][q] - take
            left = max(0.0, left - take)
    return sched, back


def lag_row(demand_tot, cum_plan, cum_sched):
    out = []
    for q in range(NQ):
        if demand_tot[q] > 0.5:
            cnt = sum(1 for x in cum_sched if x < cum_plan[q] - 1)
            out.append(cnt + 1 - (q + 1))
        else:
            out.append(0)
    return out


def cumsum(xs):
    out, t = [], 0.0
    for x in xs:
        t += x
        out.append(t)
    return out


def finish_idx(row, unscheduled=0.0):
    if unscheduled > 0.5:
        return 13
    if sum(row) < 0.5:
        return 0
    return max([q + 1 for q in range(NQ) if row[q] > 0.5] or [0])


def run(p6, hist, inp):
    R = {}
    six = [r for r in p6 if r['team'][:1] == '6']
    projects, prios = inp['projects'], inp['priorities']
    proj_l = [p.lower() for p in projects]

    # ---- Inputs-derived values
    prio_ok = all(sum(1 for p in prios if p == k) == 1 for k in (1, 2, 3))
    R['prio_check'] = 'OK' if prio_ok else 'Use each of 1, 2, 3 once'
    excl = [e if e != '' else '~' for e in inp['excl']]
    comp = [r for r in six if r['status'] == 'Completed' and r['team'] not in excl]
    sb, sa = sum(r['budget'] for r in comp), sum(r['actual'] for r in comp)
    hist600 = 0.0 if sb == 0 else sa / sb - 1
    R['hist600'] = hist600
    clamped = min(inp['cap'], max(inp['floor'], hist600))
    mode = inp['margin_mode']
    margin = clamped if mode == 'Historical' else inp['custom'] if mode == 'Custom' else (clamped + inp['custom']) / 2
    R['margin600'] = margin
    apply_all = 1 if inp['apply_to'] == 'All remaining work' else 0
    R['apply_all'] = apply_all

    def mfac(r):
        return 1 + margin * (apply_all + (1 - apply_all) * (r['status'] == 'Not Started'))

    data_date = max(r['dd'] for r in p6)
    plan_start = data_date + 1
    R['data_date'] = data_date
    R['plan_start'] = plan_start
    tgt = ser(inp['target'])
    td, pd = to_date(tgt), to_date(plan_start)
    target_idx = max(1, min(12, (td.year - pd.year) * 4 + math.ceil(td.month / 3) - math.ceil(pd.month / 3) + 1))
    R['target_idx'] = target_idx
    curve_no = ['Flat', 'Front-loaded', 'Back-loaded', 'Bell'].index(inp['curve']) + 1
    R['curve_no'] = curve_no
    sigma = inp['sigma']
    bell_lo, bell_hi = norm_cdf(-0.5 / sigma), norm_cdf(0.5 / sigma)
    R['bell_lo'], R['bell_hi'] = bell_lo, bell_hi

    qs = quarters(plan_start)
    R['quarters'] = qs
    weeks = [q['weeks'] for q in qs]

    # ---- Capacity sheet
    include_l = [h.lower() for h in inp['include'] if h != '']
    hist_end = max(h['start'] for h in hist)
    R['hist_end'] = hist_end
    week_dates = [hist_end - 7 * (103 - i) for i in range(104)]
    wk_tot = defaultdict(float)
    for h in hist:
        if h['team'][:1] == '6' and h['proj'].lower() in include_l:
            wk_tot[h['start']] += h['hrs']
    weekly = [wk_tot.get(d, 0.0) for d in week_dates]
    R['weekly_dates'], R['weekly'] = week_dates, weekly
    roll13 = [sum(weekly[i - 12:i + 1]) / 13 for i in range(12, 104)]
    R['roll13'] = roll13
    recent = sum(weekly[78:104]) / 26
    best = max(0.0, max(roll13))
    R['recent600'], R['best600'] = recent, best
    R['best600_window_end'] = week_dates[12 + roll13.index(max(roll13))]
    cap_recent = max(0.0, recent * inp['factor'] - inp['reserve'])
    cap_best = max(0.0, best * inp['factor'] - inp['reserve'])
    manual = float(inp['manual']) if isinstance(inp['manual'], (int, float)) else 0.0
    basis = inp['cap_basis']
    cap_use = manual if (basis == 'Manual' and manual > 0) else cap_recent if basis == 'Recent 26-week average' else cap_best
    R['cap_recent'], R['cap_best'], R['cap_use'] = cap_recent, cap_best, cap_use
    R['cap_people'] = cap_use / inp['std']
    projl_set = set(proj_l)
    last8 = sum(weekly[96:104]) / 8
    own8 = sum(h['hrs'] for h in hist if h['start'] > hist_end - 56 and h['team'][:1] == '6'
               and h['proj'].lower() in projl_set) / 8
    R['other_hulls_now'] = last8 - own8

    def hsum(pred_team, lo, hi=None, projs=None):
        projs = include_l if projs is None else projs
        t = 0.0
        for h in hist:
            if h['start'] > lo and (hi is None or h['start'] <= hi) and pred_team(h['team']) and h['proj'].lower() in projs:
                t += h['hrs']
        return t

    win_ends = [hist_end - 7 * 4 * k for k in range(23)]
    R['window_ends'] = win_ends

    def measured(pred):
        rec = hsum(pred, hist_end - 182) / 26
        wins = [hsum(pred, e - 91, e) / 13 for e in win_ends]
        return rec, max(0.0, max(wins)), wins

    fams = []
    for code, name in inp['families']:
        if code == '':
            fams.append(dict(code='', name=name, recent=0, best=0, wins=[0] * 23))
            continue
        rec, bst, wins = measured(lambda t, c=code: t.startswith(c))
        fams.append(dict(code=code, name=name, recent=rec, best=bst, wins=wins))
    fam_names = {c: n for c, n in inp['families']}
    teams = []
    for code in inp['watch']:
        if code == '':
            continue
        rec, bst, wins = measured(lambda t, c=code: t == c)
        teams.append(dict(code=code, family=fam_names.get(code[:2], ''), recent=rec, best=bst, wins=wins))

    # ---- 600 Rebalance: planned demand
    caps_ms = []
    for m in inp['milestones']:
        caps_ms.append(eomonth(ser(m)) if ser(m) > 0 else MAXDATE)
    grid = []  # P6 hours incl. margin by quarter, per project (row 48-50)
    for j, p in enumerate(projects):
        row = [0.0] * NQ
        for r in six:
            if r['proj'].lower() != p.lower():
                continue
            w = r['rem'] * mfac(r)
            if w == 0:
                continue
            sh = spread_row(r['start'], r['fin'], caps_ms[j], qs)
            for q in range(NQ):
                row[q] += w * sh[q]
        grid.append(row)
    R['grid'] = grid
    first_q, last_q = [], []
    for row in grid:
        tot = sum(row)
        first_q.append(1 if tot < 0.5 else 13 - max([(13 - (q + 1)) for q in range(NQ) if row[q] > 0.5] or [0]))
        last_q.append(1 if tot < 0.5 else max([q + 1 for q in range(NQ) if row[q] > 0.5] or [0]))
    R['first_q'], R['last_q'] = first_q, last_q

    def cdf(x):
        if curve_no == 1:
            return x
        if curve_no == 2:
            return 1 - (1 - x) ** 2
        if curve_no == 3:
            return x ** 2
        return (norm_cdf((x - 0.5) / sigma) - bell_lo) / (bell_hi - bell_lo)

    weights = []
    for j, row in enumerate(grid):
        tot = sum(row)
        wrow = []
        for q in range(NQ):
            if tot < 0.5:
                wrow.append(0.0)
            elif inp['demand_basis'] == 'P6 dates':
                wrow.append(row[q] / tot)
            else:
                B, D = first_q[j], last_q[j]
                x1 = min(1, max(0, ((q + 1) - B + 1) / (D - B + 1)))
                x0 = min(1, max(0, ((q + 1) - B) / (D - B + 1)))
                wrow.append(cdf(x1) - cdf(x0))
        weights.append(wrow)
    R['weights'] = weights
    totals = [sum(row) for row in grid]
    demand = [[totals[j] * weights[j][q] for q in range(NQ)] for j in range(3)]
    R['demand'], R['totals'] = demand, totals
    p6_finish = []
    for j, p in enumerate(projects):
        if totals[j] < 0.5:
            p6_finish.append(None)
        elif ser(inp['milestones'][j]) > 0:
            p6_finish.append(eomonth(ser(inp['milestones'][j])))
        else:
            p6_finish.append(max([r['fin'] for r in six if r['proj'].lower() == p.lower() and r['rem'] > 0] or [0]))
    R['p6_finish'] = p6_finish
    dem_tot = [sum(demand[j][q] for j in range(3)) for q in range(NQ)]
    capq = [cap_use * w for w in weeks]
    R['dem_tot'], R['capq'] = dem_tot, capq
    R['variance'] = [capq[q] - dem_tot[q] for q in range(NQ)]

    # ---- greedy (cross-check block, = Solver plan)
    order = []
    for k in (1, 2, 3):
        try:
            order.append(prios.index(k))
        except ValueError:
            order.append(0)  # IFERROR(...,1) -> demand row 1
    sched_o, back_o = greedy([demand[j] for j in order], capq)
    sched = [[0.0] * NQ for _ in range(3)]
    back = [[0.0] * NQ for _ in range(3)]
    for k, j in enumerate(order):
        sched[j], back[j] = sched_o[k], back_o[k]
    R['sched'], R['back_by_proj'] = sched, back
    R['not_scheduled'] = [back[j][NQ - 1] for j in range(3)]
    R['objective'] = sum((4 - prios[j]) * (q + 1) * sched[j][q] for j in range(3) for q in range(NQ)) \
        + 1000 * sum(R['not_scheduled'])
    cum_plan = cumsum(dem_tot)
    sched_tot = [sum(sched[j][q] for j in range(3)) for q in range(NQ)]
    cum_sched = cumsum(sched_tot)
    R['sched_tot'], R['cum_plan'], R['cum_sched'] = sched_tot, cum_plan, cum_sched
    R['backlog'] = [cum_plan[q] - cum_sched[q] for q in range(NQ)]
    R['lag'] = lag_row(dem_tot, cum_plan, cum_sched)
    R['finish_idx'] = [finish_idx(sched[j], R['not_scheduled'][j]) for j in range(3)]
    R['finish_label'] = [('After ' + qs[-1]['label']) if f > 12 else ('' if f == 0 else qs[f - 1]['label'])
                         for f in R['finish_idx']]
    need = []
    for q in range(NQ):
        if q + 1 <= target_idx:
            need.append(sum(dem_tot[q:target_idx]) / sum(weeks[q:target_idx]))
        else:
            need.append(0.0)
    R['need_row'] = need
    R['cap_needed'] = max(need)
    R['gap_people'] = max(0.0, R['cap_needed'] - cap_use) / inp['std']
    R['p6_after_target'] = 0.0 if target_idx >= 12 else sum(dem_tot[target_idx:])

    # ---- Results summary
    rem_p6 = sum(r['rem'] for r in six if r['proj'].lower() in projl_set)
    R['rem_p6'] = rem_p6
    R['rem_incl'] = sum(totals)
    R['margin_applied'] = 0 if rem_p6 == 0 else R['rem_incl'] / rem_p6 - 1
    mx = max([f for f in p6_finish if f] or [0])
    R['p6_finish_label'] = '' if mx == 0 else qlabel(mx)
    mf = max(R['finish_idx'])
    R['rebalanced_finish_label'] = ('After ' + qs[-1]['label']) if mf > 12 else ('' if mf == 0 else qs[mf - 1]['label'])
    R['peak_backlog'] = max(R['backlog'])
    R['longest_lag'] = max(R['lag'])
    R['change_quarters'] = []
    e5 = to_date(qs[0]['start'])
    for j in range(3):
        if p6_finish[j] is None or R['finish_idx'][j] in (0,) or R['finish_idx'][j] > 12:
            R['change_quarters'].append('n/a')
            continue
        d9 = to_date(p6_finish[j])
        pq = (d9.year - e5.year) * 4 + math.ceil(d9.month / 3) - math.ceil(e5.month / 3) + 1
        R['change_quarters'].append(R['finish_idx'][j] - pq)

    # ---- capacity scenarios (Recent / Best 13-week), formula version
    scen = {}
    for name, c in (('recent', cap_recent), ('best', cap_best)):
        s_o, b_o = greedy([demand[j] for j in order], [max(0.0, c * w) for w in weeks])
        cs = cumsum([sum(s_o[k][q] for k in range(3)) for q in range(NQ)])
        fin = {}
        for k, j in enumerate(order):
            f = finish_idx(s_o[k], b_o[k][NQ - 1])
            fin[projects[j]] = ('After ' + qs[-1]['label']) if f > 12 else ('' if f == 0 else qs[f - 1]['label'])
        scen[name] = dict(capacity=c, finish=fin, lag=lag_row(dem_tot, cum_plan, cs),
                          longest_lag=max(lag_row(dem_tot, cum_plan, cs)),
                          peak_backlog=max(sum(b_o[k][q] for k in range(3)) for q in range(NQ)),
                          sched=[s_o[order.index(j)] for j in range(3)])
    R['scenarios'] = scen

    # ---- Trades
    pw = plan_start + 7
    trades = []
    for f in fams:
        code = f['code']
        rows = [r for r in p6 if code != '' and r['team'][:2] == code]
        a = [0.0] * NQ
        for r in rows:
            w = r['rem'] * mfac(r)
            if w == 0:
                continue
            sh = spread_row(r['start'], r['fin'], MAXDATE, qs)  # no milestone cap, always P6 dates
            for q in range(NQ):
                a[q] += w * sh[q]
        D = sum(a)
        G = (f['recent'] if basis == 'Recent 26-week average' else f['best']) * inp['factor']
        worked, backl = [], []
        prev = 0.0
        for q in range(NQ):
            w_ = min(G * weeks[q], prev + a[q])
            worked.append(w_)
            prev = prev + a[q] - w_
            backl.append(prev)
        cp, cw = cumsum(a), cumsum(worked)
        lag = lag_row(a, cp, cw)
        lastp6 = 0 if D < 0.5 else max([q + 1 for q in range(NQ) if a[q] > 0.5] or [0])
        rate = []
        for q in range(NQ):
            if lastp6 == 0 or q + 1 > lastp6:
                rate.append(0.0)
            else:
                rate.append(sum(a[q:lastp6]) / sum(weeks[q:lastp6]))
        t = dict(code=code, name=f['name'], pool='' if code == '' else '600s', D=D, E=f['recent'],
                 F=f['best'], G=G, A=a, B=worked, C=backl, cum_plan=cp, cum_worked=cw, lag_row=lag,
                 rate_row=rate, last_p6_q=lastp6)
        if D < 0.5:
            t.update(H='', I='', J='', K='', L='', M='', N='', O='', S='', U='', V='', W=0, X='', Y='', Z=0)
        else:
            Z = 13 if backl[-1] > 0.5 else max([q + 1 for q in range(NQ) if worked[q] > 0.5] or [0])
            J, K = max(lag), max(backl)
            t['H'] = qs[lastp6 - 1]['label'] if lastp6 else '#VALUE!'
            t['Z'] = Z
            t['I'] = ('After ' + qs[-1]['label']) if Z > 12 else qs[Z - 1]['label']
            t['J'], t['K'] = J, K
            t['L'] = ('No capacity history' if G <= 0 else 'Cannot finish within 12 quarters' if backl[-1] > 0.5
                      else (f"Runs {J} quarter{'s' if J > 1 else ''} behind P6" if J >= 1 else 'OK'))
            t['M'] = max(rate)
            t['N'] = '' if G <= 0 else t['M'] / G
            t['O'] = '' if G <= 0 else max(a[q] / (G * weeks[q]) for q in range(NQ))
            t['S'] = '' if f['best'] <= 0 else f['recent'] / f['best']
            srem = sum(r['rem'] for r in rows)
            t['U'] = sum(r['rem'] * r['flt'] for r in rows) / srem / inp['std']
            t['V'] = sum(r['rem'] for r in rows if r['flt'] <= 0) / srem
            O = t['O'] if t['O'] != '' else 0
            if G <= 0:
                W = 1e9
            elif J == 0 and O <= 1:
                W = 0
            else:
                W = J * 1e7 + K + (5e8 if backl[-1] > 0.5 else 0) + (6 + len(trades)) / 1000
            t['W'] = W
            t['X'] = 'None' if W <= 0 else ('High' if (G <= 0 or backl[-1] > 0.5 or J >= 2) else 'Medium' if J >= 1 else 'Low')
        t['P'] = 0.0 if code == '' else sum(r['rem'] for r in rows if r['fin'] < pw) * (1 + margin)
        if code == '':
            t['Q'] = t['R'] = t['T'] = ''
        else:
            cb = sum(r['budget'] for r in rows if r['status'] == 'Completed')
            t['Q'] = '' if cb < 5000 else sum(r['actual'] for r in rows if r['status'] == 'Completed') / cb - 1
            ib = sum(r['budget'] for r in rows if r['status'] == 'In Progress')
            t['R'] = '' if ib < 5000 else sum(r['actual'] + r['rem'] for r in rows if r['status'] == 'In Progress') / ib - 1
            if f['recent'] <= 0:
                t['T'] = ''
            else:
                own = hsum(lambda tm, c=code: tm.startswith(c), hist_end - 182, projs=projl_set)
                t['T'] = max(0.0, 1 - own / 26 / f['recent'])
        if D >= 0.5:
            G_ = G
            t['Y'] = ('No capacity history' if G_ <= 0 else 'No bottleneck' if t['W'] <= 0 else
                      'Not enough capacity' if t['N'] > 1 else
                      'Overdue work dated on the data date' if t['P'] >= 0.5 * t['K'] else 'Peak overload (timing)')
        trades.append(t)
    R['trades'] = trades
    R['trades_total_D'] = sum(t['D'] for t in trades)
    R['trades_total_G'] = sum(t['G'] for t in trades)

    # ---- Results trade-check summary
    R['n_trades_behind'] = sum(1 for t in trades if isinstance(t['L'], str) and
                               (t['L'].startswith('Runs') or t['L'].startswith('Cannot') or t['L'].startswith('No cap')))
    jn = [t['J'] if isinstance(t['J'], (int, float)) else 0 for t in trades]
    if max(jn) == 0:
        R['furthest_behind'] = 'None'
    else:
        t0 = trades[jn.index(max(jn))]
        R['furthest_behind'] = f"{t0['name']} – {max(jn)} quarter{'s' if max(jn) > 1 else ''}"
    mz = max(t['Z'] for t in trades)
    R['latest_trade_finish'] = ('After ' + qs[-1]['label']) if mz > 12 else ('' if mz == 0 else qs[mz - 1]['label'])

    # ---- Bottlenecks top table
    ws_ = [t['W'] for t in trades]
    ranked = sorted([(w, i) for i, w in enumerate(ws_) if w > 0], key=lambda x: (-x[0], x[1]))[:8]
    top = []
    for rank, (w, i) in enumerate(ranked, 1):
        t = trades[i]
        top.append(dict(rank=rank, trades_row=i + 1, family=f"{t['code']} – {t['name']}", severity=t['X'],
                        lag=t['J'], cause=t['Y'], evidence=evidence_text(t), action=action_text(t, inp['std'])))
    R['top'] = top
    # chart family detail
    ci = next((i for i, t in enumerate(trades) if t['code'] == inp['chart_fam']), None)
    R['chart_fam_idx'] = 0 if ci is None else ci + 1
    if ci is not None:
        t = trades[ci]
        R['detail'] = [dict(q=q + 1, label=qs[q]['label'], planned=t['A'][q], worked=t['B'][q],
                            capacity=t['G'] * weeks[q], backlog=t['C'][q]) for q in range(NQ)]
    R['chart_title'] = "Trade in detail: " + inp['chart_fam'] + " – " + (fam_names.get(inp['chart_fam'], 'not found – check the code on Inputs'))

    # ---- Teams to watch
    tw = []
    for tm in teams:
        code = tm['code']
        rows = [r for r in p6 if r['team'] == code]
        C_ = sum(r['rem'] * mfac(r) for r in rows)
        D_ = sum(r['rem'] for r in rows if r['fin'] < pw) * (1 + margin)
        if C_ < 0.5:
            E_ = ''
        else:
            mf_ = max([r['fin'] for r in rows if r['rem'] > 0] or [0])
            E_ = C_ / max(1, (mf_ - plan_start) / 7)
        best_, rec_ = tm['best'], tm['recent']
        if C_ < 0.5:
            F_ = 'No remaining hours.'
        elif best_ <= 0:
            F_ = 'No capacity history for this team.'
        elif D_ >= 0.5 * C_:
            F_ = f"Overdue work: {t_int(D_)} hrs ({t_pct(D_ / C_)} of its hours) are dated in the first week – re-status and re-date in P6."
        elif E_ > best_:
            F_ = (f"Not enough capacity: needs {t_int(E_)} hrs/week on average against {t_int(best_)} proven – about "
                  f"{int(roundup((E_ - best_) / inp['std']))} more people.")
        elif D_ >= 0.25 * C_:
            F_ = f"Overdue work: {t_int(D_)} hrs ({t_pct(D_ / C_)} of its hours) are dated in the first week – re-status and re-date in P6."
        elif E_ > rec_:
            F_ = f"Crew must grow: booking {t_int(rec_)} hrs/week now, needs {t_int(E_)} on average."
        else:
            F_ = 'Keeping pace at its current rate.'
        cb = sum(r['budget'] for r in rows if r['status'] == 'Completed')
        ca = sum(r['actual'] for r in rows if r['status'] == 'Completed')
        G_ = f"Recent {t_int(rec_)} hrs/week; proven {t_int(best_)} hrs/week. "
        if cb == 0:
            G_ += 'No completed work yet.'
        else:
            ratio = ca / cb - 1
            if abs(ratio) < 0.005:
                G_ += 'Completed work came in on budget ('
            else:
                G_ += f"Completed work ran {t_pct(abs(ratio))}{' over' if ca >= cb else ' under'} budget ("
            G_ += f"{t_int(cb)} budget hrs)."
        tw.append(dict(team=code, family=tm['family'], recent=rec_, best=best_, remaining_incl_margin=C_,
                       first_week_hours=D_, rate_needed=E_, reading=F_, measured=G_, windows=tm['wins']))
    R['teams'] = tw
    R['families_capacity'] = fams

    # ---- Results data checks
    hist6 = [h for h in hist if h['team'][:1] == '6']
    fam_codes = [c for c, _ in inp['families']]
    chk = []
    b = len(p6)
    chk.append(('P6_Data rows loaded', b, 'OK' if b > 0 else 'Refresh the P6 queries'))
    b = len(hist)
    chk.append(('P6_History rows loaded', b, 'OK' if b > 0 else 'Refresh the P6 queries'))
    b = 'Text' if isinstance(p6[0]['team'], str) else 'Number'
    chk.append(('Team codes stored as text', b, 'OK' if b == 'Text' else 'Set the Team column to text in the query'))
    b = sum(r['rem'] for r in six if r['proj'].lower() not in projl_set)
    chk.append(('Remaining 600s hours on projects not listed on Inputs', b, 'OK' if b < 1 else 'Add the project on Inputs'))
    b = sum(r['rem'] for r in six if r['team'][:2] not in fam_codes)
    chk.append(('Remaining 600s hours in trade families not listed on Inputs', b, 'OK' if b < 1 else 'Add the family on Inputs'))
    b = R['rem_incl'] - sum(r['rem'] * mfac(r) for r in six if r['proj'].lower() in projl_set)
    chk.append(('Hours in the quarterly grid minus P6 remaining with margin', b, 'OK' if abs(b) < 1 else 'Check P6 dates'))
    b = R['prio_check']
    chk.append(('Priorities 1, 2, 3 each used once', b, 'OK' if b == 'OK' else 'Fix on Inputs'))
    b = sum(R['not_scheduled'])
    chk.append(('Hours not scheduled within 12 quarters', b, 'OK' if b < 1 else 'Capacity too low – review Inputs'))
    b = 0 if rem_p6 == 0 else sum(r['rem'] for r in six if r['proj'].lower() in projl_set and r['fin'] < pw) / rem_p6
    chk.append(('Share of 600s hours dated in the first week (overdue work)', b,
                'OK' if b <= 0.1 else 'Info – ask the scheduler to re-date overdue work in P6'))
    b = sum(1 for d in week_dates if d > data_date)
    chk.append(('History weeks dated after the P6 data date', b,
                'OK' if b == 0 else 'Info – confirm the period calendar with the P6 administrator'))
    b = sum(1 for h in hist6 if h['hrs'] < 0)
    chk.append(('600s history rows with negative hours (P6 corrections)', b,
                'OK' if b == 0 else 'Info – corrections are netted into the weekly totals'))
    b = sum(h['hrs'] for h in hist6 if h['start'] > hist_end - 182) - \
        sum(h['hrs'] for h in hist6 if h['start'] > hist_end - 182 and h['proj'].lower() in include_l)
    chk.append(('600s history hours (last 26 weeks) on hulls not counted', b,
                'OK' if b < 1 else 'Info – copies/snapshots are expected here; add any real hull on Inputs'))
    R['checks'] = chk
    sts = [c[2] for c in chk]
    n_ok = sum(1 for s in sts if s.startswith('OK'))
    n_info = sum(1 for s in sts if s.startswith('Info'))
    if n_ok + n_info == len(sts):
        R['checks_status'] = f"OK – {n_info} item(s) for information below" if n_info > 0 else 'OK'
    else:
        R['checks_status'] = f"{len(sts) - n_ok - n_info} check(s) need attention – see Data checks below"
    R['header'] = (f"P6 data date {to_date(data_date).strftime('%d-%b-%Y')}   |   plan starts "
                   f"{to_date(plan_start).strftime('%d-%b-%Y')}   |   capacity basis: {basis}   |   demand basis: {inp['demand_basis']}")
    return R


def evidence_text(t):
    if t['Y'] == 'No capacity history':
        return ('No hours were booked by this trade on counted hulls in the last two years, so its capacity '
                'cannot be measured.')
    s = (f"Needs {t_int(t['M'])} hrs/week to hold its P6 finish; proven capacity is {t_int(t['G'])} "
         f"({t_pct(t['N'])} of capacity). The peak quarter asks for {t_1(t['O'])} times capacity. "
         f"{t_int(t['P'])} hrs are dated in the first week. Work runs up to {t['J']} quarter(s) behind P6; "
         f"peak backlog {t_int(t['K'])} hrs.\nAlso: ")
    n = lambda v: v if isinstance(v, (int, float)) else 0  # noqa: E731  N()
    also = ''
    if n(t['Q']) >= 0.15:
        also += f"Completed work ran {t_pct(t['Q'])} over budget. "
    if n(t['R']) >= 0.15:
        also += f"In-progress work is running {t_pct(t['R'])} over budget. "
    if isinstance(t['S'], (int, float)) and t['S'] < 0.6:
        also += f"The crew is at {t_pct(t['S'])} of its proven rate. "
    if n(t['T']) >= 0.3:
        also += f"{t_pct(t['T'])} of its recent hours went to other hulls. "
    if n(t['V']) >= 0.3:
        also += f"{t_pct(t['V'])} of its hours have no float. "
    return s + (also if also else 'no other factors identified.')


def action_text(t, std):
    y = t['Y']
    if y == 'Not enough capacity':
        d = t['M'] - t['G']
        return (f"Add about {int(roundup(d / std))} people ({t_int(d)} hrs/week) until {t['H']} to hold P6, or plan "
                f"for this trade to finish in {t['I']}. It is booking {t_int(t['E'])} hrs/week today.")
    if y == 'Overdue work dated on the data date':
        wk = round_half_away(t['P'] / t['G'])
        return (f"Ask the scheduler to re-status and re-date the {t_int(t['P'])} hrs dated in the first week (about "
                f"{int(max(1, wk))}{' week' if wk <= 1 else ' weeks'} of this trade's capacity). The rest of its plan "
                f"fits within capacity.")
    if y == 'Peak overload (timing)':
        return (f"Total hours fit within capacity. Level the peak: about {t_int(t['K'])} hrs move later by up to "
                f"{t['J']} quarter(s). Average float is {t_int(t['U'])} weeks.")
    return 'Enter a manual capacity for this trade, or confirm its hours are booked under another Team code.'


# ------------------------------------------------------------- comparison
COL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'


def colname(i):  # 1-based
    s = ''
    while i:
        i, r = divmod(i - 1, 26)
        s = COL[r] + s
    return s


def compare(R, path=WB_PATH):
    wb = openpyxl.load_workbook(path, data_only=True)
    res = []

    def cell(sheet, ref):
        v = wb[sheet][ref].value
        if isinstance(v, dt.datetime):
            return ser(v)
        return v

    def chk(name, got, sheet, ref, tol=TOL):
        exp = cell(sheet, ref)
        if isinstance(exp, (int, float)) and isinstance(got, (int, float)):
            ok = abs(exp - got) <= tol
        else:
            ok = (exp if exp is not None else '') == (got if got is not None else '')
        res.append((ok, name, f"{sheet}!{ref}", got, exp))

    Q = [colname(5 + q) for q in range(NQ)]  # E..P
    chk('Priority check', R['prio_check'], 'Inputs', 'D9')
    chk('ApplyAll', R['apply_all'], 'Inputs', 'D16')
    chk('Historical overrun 600s', R['hist600'], 'Inputs', 'D17', 1e-9)
    chk('Margin in use', R['margin600'], 'Inputs', 'D18', 1e-9)
    chk('Capacity in use', R['cap_use'], 'Inputs', 'D26')
    chk('Curve no', R['curve_no'], 'Inputs', 'D30')
    chk('Bell lo', R['bell_lo'], 'Inputs', 'D32', 1e-12)
    chk('Bell hi', R['bell_hi'], 'Inputs', 'D33', 1e-12)
    chk('Data date', R['data_date'], 'Inputs', 'D38')
    chk('Plan start', R['plan_start'], 'Inputs', 'D39')
    chk('Target quarter #', R['target_idx'], 'Inputs', 'D40')
    # Capacity
    chk('Recent 26-week 600s', R['recent600'], 'Capacity', 'C6')
    chk('Best 13-week 600s', R['best600'], 'Capacity', 'D6')
    chk('Capacity if Recent', R['cap_recent'], 'Capacity', 'G6')
    chk('Capacity if Best', R['cap_best'], 'Capacity', 'H6')
    chk('Other hulls now (8 wk)', R['other_hulls_now'], 'Capacity', 'K6')
    chk('Capacity in use (people)', R['cap_people'], 'Capacity', 'L6')
    chk('History end', R['hist_end'], 'Capacity', 'C9')
    for i in range(104):
        c = colname(6 + i)
        chk(f'Week {i+1} start', R['weekly_dates'][i], 'Capacity', f'{c}12')
        chk(f'Week {i+1} hours', R['weekly'][i], 'Capacity', f'{c}13')
    for i in range(92):
        chk(f'Rolling13 wk {i+13}', R['roll13'][i], 'Capacity', f'{colname(18 + i)}16')
    for k, f in enumerate(R['families_capacity']):
        r = 26 + k
        chk(f"Fam {f['code']} recent", f['recent'], 'Capacity', f'C{r}')
        chk(f"Fam {f['code']} best", f['best'], 'Capacity', f'D{r}')
        for w in range(23):
            chk(f"Fam {f['code']} win {w}", f['wins'][w], 'Capacity', f'{colname(6 + w)}{r}')
    for k, t in enumerate(R['teams']):
        r = 40 + k
        chk(f"Team {t['team']} family", t['family'], 'Capacity', f'B{r}')
        chk(f"Team {t['team']} recent", t['recent'], 'Capacity', f'C{r}')
        chk(f"Team {t['team']} best", t['best'], 'Capacity', f'D{r}')
        for w in range(23):
            chk(f"Team {t['team']} win {w}", t['windows'][w], 'Capacity', f'{colname(6 + w)}{r}')
    # 600 Rebalance
    S = '600 Rebalance'
    for q in range(NQ):
        c = Q[q]
        chk(f'Q{q+1} label', R['quarters'][q]['label'], S, f'{c}3')
        chk(f'Q{q+1} start', R['quarters'][q]['start'], S, f'{c}5')
        chk(f'Q{q+1} working weeks', R['quarters'][q]['weeks'], S, f'{c}6', 1e-9)
        chk(f'Q{q+1} next start', R['quarters'][q]['next'], S, f'{c}7')
        chk(f'Q{q+1} total demand', R['dem_tot'][q], S, f'{c}12')
        chk(f'Q{q+1} capacity', R['capq'][q], S, f'{c}13')
        chk(f'Q{q+1} variance', R['variance'][q], S, f'{c}14')
        chk(f'Q{q+1} backlog', R['backlog'][q], S, f'{c}22')
        chk(f'Q{q+1} lag', R['lag'][q], S, f'{c}35')
        chk(f'Q{q+1} cap needed', R['need_row'][q], S, f'{c}36')
        chk(f'Q{q+1} cum planned', R['cum_plan'][q], S, f'{c}33')
        chk(f'Q{q+1} cum scheduled', R['cum_sched'][q], S, f'{c}34')
        for j in range(3):
            chk(f'P{j+1} Q{q+1} demand', R['demand'][j][q], S, f'{c}{9+j}')
            chk(f'P{j+1} Q{q+1} solver plan', R['sched'][j][q], S, f'{c}{17+j}')
            chk(f'P{j+1} Q{q+1} P6 grid', R['grid'][j][q], S, f'{c}{48+j}')
            chk(f'P{j+1} Q{q+1} weight', R['weights'][j][q], S, f'{c}{51+j}', 1e-9)
            # greedy block rows 39-41 are in priority order; here priorities = row order
            chk(f'Prio{j+1} Q{q+1} greedy', R['sched'][j][q], S, f'{c}{39+j}')
            chk(f'Prio{j+1} Q{q+1} greedy backlog', R['back_by_proj'][j][q], S, f'{c}{42+j}')
            chk(f'Recent P{j+1} Q{q+1}', R['scenarios']['recent']['sched'][j][q], S, f'{c}{57+j}')
            chk(f'Best P{j+1} Q{q+1}', R['scenarios']['best']['sched'][j][q], S, f'{c}{68+j}')
        chk(f'Recent Q{q+1} lag', R['scenarios']['recent']['lag'][q], S, f'{c}64')
        chk(f'Best Q{q+1} lag', R['scenarios']['best']['lag'][q], S, f'{c}75')
    for j in range(3):
        chk(f'P{j+1} total required', R['totals'][j], S, f'C{9+j}')
        chk(f'P{j+1} P6 finish date', R['p6_finish'][j], S, f'D{9+j}')
        chk(f'P{j+1} rebalanced finish', R['finish_label'][j], S, f'D{17+j}')
        chk(f'P{j+1} finish #', R['finish_idx'][j], S, f'T{17+j}')
        chk(f'P{j+1} not scheduled', R['not_scheduled'][j], S, f'Q{17+j}')
        chk(f'P{j+1} first q', R['first_q'][j], S, f'B{48+j}')
        chk(f'P{j+1} last q', R['last_q'][j], S, f'D{48+j}')
    chk('Total demand', sum(R['totals']), S, 'C12')
    chk('Solver objective', R['objective'], S, 'C24')
    chk('Cross-check objective', R['objective'], S, 'C25')
    chk('P6 hours after target', R['p6_after_target'], S, 'C37')
    # Results
    S = 'Results'
    chk('Header', R['header'], S, 'A2')
    chk('Data checks status', R['checks_status'], S, 'B6')
    chk('Remaining hours (P6)', R['rem_p6'], S, 'B11')
    chk('Margin applied', R['margin_applied'], S, 'C11', 1e-9)
    chk('Remaining incl. margin', R['rem_incl'], S, 'D11')
    chk('Capacity in use', R['cap_use'], S, 'E11')
    chk('P6 finish', R['p6_finish_label'], S, 'F11')
    chk('Rebalanced finish', R['rebalanced_finish_label'], S, 'G11')
    chk('Peak backlog', R['peak_backlog'], S, 'H11')
    chk('Longest lag', R['longest_lag'], S, 'I11')
    chk('Capacity needed for target', R['cap_needed'], S, 'J11')
    chk('Gap to target (people)', R['gap_people'], S, 'K11')
    chk('P6 hours after target', R['p6_after_target'], S, 'L11')
    for j in range(3):
        chk(f'P{j+1} change (quarters)', R['change_quarters'][j], S, f'F{17+j}')
        chk(f'P{j+1} P6 finish q', qlabel(R['p6_finish'][j]), S, f'D{17+j}')
    for k, (nm, row) in enumerate((('recent', 24), ('best', 25))):
        sc = R['scenarios'][nm]
        chk(f'Scenario {nm} capacity', sc['capacity'], S, f'B{row}')
        for j, cl in enumerate('CDE'):
            chk(f'Scenario {nm} finish P{j+1}', sc['finish'][R_projects(R)[j]], S, f'{cl}{row}')
        chk(f'Scenario {nm} longest lag', sc['longest_lag'], S, f'F{row}')
        chk(f'Scenario {nm} peak backlog', sc['peak_backlog'], S, f'G{row}')
    chk('Trades behind P6', R['n_trades_behind'], S, 'B31')
    chk('Trade furthest behind', R['furthest_behind'], S, 'B32')
    chk('Latest trade finish', R['latest_trade_finish'], S, 'B33')
    for k, (nm, v, st) in enumerate(R['checks']):
        chk(f'Check: {nm} (label)', nm, S, f'A{37+k}')
        chk(f'Check: {nm} (value)', v, S, f'B{37+k}', 1e-6 if isinstance(v, float) else TOL)
        chk(f'Check: {nm} (status)', st, S, f'C{37+k}')
    # Trades
    S = 'Trades'
    for k, t in enumerate(R['trades']):
        r = 6 + k
        for col in 'DEFGHIJKLMNOPQRSTUVWXYZ':
            v = t[col]
            tol = 1e-9 if col in 'NOQRSTUV' else TOL
            chk(f"Trade {t['code']} {col}", v, S, f'{col}{r}', tol)
        for q in range(NQ):
            c = Q[q]
            chk(f"Trade {t['code']} A Q{q+1}", t['A'][q], S, f'{c}{30+k}')
            chk(f"Trade {t['code']} B Q{q+1}", t['B'][q], S, f'{c}{43+k}')
            chk(f"Trade {t['code']} C Q{q+1}", t['C'][q], S, f'{c}{56+k}')
            chk(f"Trade {t['code']} cumP Q{q+1}", t['cum_plan'][q], S, f'{c}{69+k}')
            chk(f"Trade {t['code']} cumW Q{q+1}", t['cum_worked'][q], S, f'{c}{82+k}')
            chk(f"Trade {t['code']} lag Q{q+1}", t['lag_row'][q], S, f'{c}{95+k}')
            chk(f"Trade {t['code']} rate Q{q+1}", t['rate_row'][q], S, f'{c}{108+k}')
        chk(f"Trade {t['code']} last P6 q", t['last_p6_q'], S, f'D{108+k}')
    chk('Trades total D', R['trades_total_D'], S, 'D16')
    chk('Trades total G', R['trades_total_G'], S, 'G16')
    # Bottlenecks
    S = 'Bottlenecks'
    for k in range(8):
        r = 6 + k
        if k < len(R['top']):
            tp = R['top'][k]
            chk(f'Top{k+1} row', tp['trades_row'], S, f'J{r}')
            chk(f'Top{k+1} family', tp['family'], S, f'B{r}')
            chk(f'Top{k+1} severity', tp['severity'], S, f'C{r}')
            chk(f'Top{k+1} lag', tp['lag'], S, f'D{r}')
            chk(f'Top{k+1} cause', tp['cause'], S, f'E{r}')
            chk(f'Top{k+1} evidence', tp['evidence'], S, f'F{r}')
            chk(f'Top{k+1} action', tp['action'], S, f'G{r}')
        else:
            chk(f'Top{k+1} row', 0, S, f'J{r}')
    chk('Chart title', R['chart_title'], S, 'F15')
    chk('Chart family index', R['chart_fam_idx'], S, 'B76')
    for q, d in enumerate(R.get('detail', [])):
        r = 78 + q
        chk(f'Detail Q{q+1} planned', d['planned'], S, f'C{r}')
        chk(f'Detail Q{q+1} worked', d['worked'], S, f'D{r}')
        chk(f'Detail Q{q+1} capacity', d['capacity'], S, f'E{r}')
        chk(f'Detail Q{q+1} backlog', d['backlog'], S, f'F{r}')
    for k, t in enumerate(R['teams']):
        r = 39 + k
        chk(f"Watch {t['team']} remaining", t['remaining_incl_margin'], S, f'C{r}')
        chk(f"Watch {t['team']} first week", t['first_week_hours'], S, f'D{r}')
        chk(f"Watch {t['team']} rate needed", t['rate_needed'], S, f'E{r}')
        chk(f"Watch {t['team']} reading", t['reading'], S, f'F{r}')
        chk(f"Watch {t['team']} measured", t['measured'], S, f'G{r}')
    return res


def R_projects(R):
    return R['_projects']


def lp_check(R):
    """Solve the workbook's Solver LP with scipy and compare the objective with the greedy."""
    from scipy.optimize import linprog
    import numpy as np
    n, prios, D, cap = 3, R['_prios'], R['demand'], R['capq']
    nv = n * NQ + n  # x[j][q] + u[j] (not scheduled)
    c = np.zeros(nv)
    for j in range(n):
        for q in range(NQ):
            c[j * NQ + q] = (4 - prios[j]) * (q + 1)
        c[n * NQ + j] = 1000
    A, b = [], []
    for q in range(NQ):  # quarter capacity
        row = np.zeros(nv)
        for j in range(n):
            row[j * NQ + q] = 1
        A.append(row); b.append(cap[q])
    for j in range(n):  # cumulative scheduled <= cumulative planned
        for q in range(NQ):
            row = np.zeros(nv)
            row[j * NQ:j * NQ + q + 1] = 1
            A.append(row); b.append(sum(D[j][:q + 1]))
    Aeq, beq = [], []
    for j in range(n):
        row = np.zeros(nv)
        row[j * NQ:(j + 1) * NQ] = 1
        row[n * NQ + j] = 1
        Aeq.append(row); beq.append(sum(D[j]))
    r = linprog(c, A_ub=np.array(A), b_ub=np.array(b), A_eq=np.array(Aeq), b_eq=np.array(beq),
                bounds=[(0, None)] * nv, method='highs')
    return r.fun, r.x


def main(argv):
    p6, hist, inp = load()
    R = run(p6, hist, inp)
    R['_projects'] = inp['projects']
    R['_prios'] = inp['priorities']
    res = compare(R)
    fails = [x for x in res if not x[0]]
    width = max(len(x[1]) for x in res)
    print(f"{'RESULT':6}  {'CHECK':{width}}  {'CELL':28}  COMPUTED  |  WORKBOOK")
    for ok, name, ref, got, exp in res:
        if ok and '--verbose' not in argv:
            continue
        print(f"{'PASS' if ok else 'FAIL':6}  {name:{width}}  {ref:28}  {got!r}  |  {exp!r}")
    groups = defaultdict(lambda: [0, 0])
    for ok, name, ref, got, exp in res:
        g = ref.split('!')[0]
        groups[g][0 if ok else 1] += 1
    print('\nSummary by sheet (pass / fail):')
    for g, (p, f) in groups.items():
        print(f"  {g:15} {p:5} / {f}")
    print(f"TOTAL: {len(res) - len(fails)} passed, {len(fails)} failed of {len(res)} comparisons")
    if '--lp' in argv:
        obj, x = lp_check(R)
        print(f"\nLP (scipy HiGHS) optimum = {obj:.4f}; greedy objective = {R['objective']:.4f}; "
              f"difference = {obj - R['objective']:.6f}")
    if '--write-golden' in argv:
        from golden import build_golden  # tools/research/C/golden.py
        g = build_golden(R, inp, res)
        os.makedirs(os.path.dirname(GOLDEN_PATH), exist_ok=True)
        with open(GOLDEN_PATH, 'w', encoding='utf-8') as fh:
            json.dump(g, fh, indent=1, ensure_ascii=False)
        print('wrote', GOLDEN_PATH)
    return 0 if not fails else 1


if __name__ == '__main__':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    sys.exit(main(sys.argv[1:]))
