"""Re-derive every metric of the hidden '610-690 Review' sheet from the team
sheet rows (sheets 610..690), compare with the values stored in the Review
sheet, and write docs/research/golden/pva-review.json (derived aggregates only).

Definitions (reverse-engineered from the Review formulas + static values):
  workstream  = one sub-team block (not the ALL TABLES block) on sheets 610..690 (62)
  slot        = one S-code x week-position (5 S-codes x 52 positions, D..BC)
  position p  = column index - 3 (D=1).  W14 = Q, W36 = AM, recent = AQ:AT (p40..43).
  planned/worked = SUM of the numeric cells (negatives kept, blanks ignored)
  zero-planned worked % = SUM(actual where planned == 0 numeric AND actual > 0) / worked
  W14+36 % = (planned@p14 + planned@p36) / planned   (0 if planned <= 0)
  negative pair = slot with planned < 0 or actual < 0
  active pair   = slot with planned != 0 or actual != 0 (numeric, nonzero)
"""
import sys, os, json, math
from collections import Counter, defaultdict, OrderedDict
sys.path.insert(0, os.path.dirname(__file__))
import common, blocks

SPIKE = (14, 36)
RECENT = (40, 41, 42, 43)
NSLOTS = 52
NOT_COMPARABLE = {'693', '697'}
OUT = os.path.join('docs', 'research', 'golden', 'pva-review.json')


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


MODE = 'workbook'   # 'workbook' | 'snapshot43' | 'report'
RAW_IDX = None       # set by main() for snapshot mode


def slot_values(block, mode=None):
    """Return list of (scode, prow, arow, planned[52], actual[52]).

    mode 'workbook'  : slot i = column position i (what the Review formulas do).
    mode 'report'    : slot i = report index i taken from the header label
                       ('Week N'); on 610/620 reports 42/43 have no column -> blank.
    mode 'snapshot43': report-index slots 1..43 only (44+ blank), with the
                       610/620 reports 42/43 back-filled from Raw Data (Code rows,
                       Period Progress/Period Actual).  Reproduces the Review's
                       hard-coded columns, which were computed when data ended at W43.
    """
    mode = mode or MODE
    out = []
    nums = blocks.label_numbers(block['labels'])
    for scode, prow, arow in blocks.pairs(block):
        if mode == 'workbook':
            p = list(prow['values']) + [None] * (NSLOTS - block['ncols'])
            a = list(arow['values']) + [None] * (NSLOTS - block['ncols'])
        else:
            p = [None] * NSLOTS; a = [None] * NSLOTS
            for i, n in enumerate(nums):
                p[n - 1] = prow['values'][i]; a[n - 1] = arow['values'][i]
            if mode == 'snapshot43':
                for k in range(43, NSLOTS):
                    p[k] = a[k] = None
                for wk in range(1, 44):
                    if wk not in nums:
                        c = RAW_IDX.get((wk, scode, block['code']))
                        if c:
                            p[wk - 1] = c[0]['Period Progress']; a[wk - 1] = c[0]['Period Actual']
        out.append((scode, prow, arow, p[:NSLOTS], a[:NSLOTS]))
    return out


def audit_row(p, a):
    """One-sided blanks / internal gaps / non-numeric for one S-code row pair.
    Leading and trailing slots where BOTH are blank are excluded."""
    present = [i for i in range(NSLOTS) if p[i] is not None or a[i] is not None]
    res = Counter()
    if not present:
        return res, None, None
    lo, hi = present[0], present[-1]
    for i in range(NSLOTS):
        for v in (p[i], a[i]):
            if v is not None and not num(v):
                res['non_numeric'] += 1
        if lo <= i <= hi:
            pb, ab = p[i] is None, a[i] is None
            if pb and ab:
                res['internal_gap'] += 1
            elif pb != ab:
                res['one_sided_blank'] += 1
    # one-sided blanks also outside [lo,hi] cannot exist by construction
    return res, lo + 1, hi + 1


def workstream_metrics(sheet, block, mode=None):
    rows = slot_values(block, mode)
    m = OrderedDict()
    m['sheet'] = sheet
    m['code'] = block['code']
    m['title'] = block['title']
    m['kind'] = block['kind']
    hr = block['header_row']
    m['source'] = f"{sheet}!B{hr}:BC{hr + 10}"
    P = W = zpw = spike = rp = rw = 0
    neg = act = 0
    nonblank = 0
    nonzero_any = 0
    neg_list = []
    audit = Counter()
    per_scode = {}
    for scode, prow, arow, p, a in rows:
        sc = Counter()
        r_audit, first, last = audit_row(p, a)
        audit.update(r_audit)
        for i in range(NSLOTS):
            pv, av = p[i], a[i]
            pn = pv if num(pv) else 0
            an = av if num(av) else 0
            pos = i + 1
            if pv is not None or av is not None:
                nonblank += 1
            P += pn; W += an
            sc['planned'] += pn; sc['worked'] += an
            if num(pv) and pv == 0 and num(av) and av > 0:
                zpw += av; sc['zero_planned_worked'] += av
            if pos in SPIKE:
                spike += pn; sc['spike_planned'] += pn
            if pos in RECENT:
                rp += pn; rw += an
                sc['recent_planned'] += pn; sc['recent_worked'] += an
            if (num(pv) and pv < 0) or (num(av) and av < 0):
                neg += 1; sc['negative_pairs'] += 1
                col = common.ref(prow['row'], 4 + i)[:-len(str(prow['row']))]
                neg_list.append(OrderedDict([
                    ('sheet', sheet), ('workstream', block['title']), ('code', block['code']),
                    ('scode', scode), ('week_position', pos),
                    ('week_label', block['labels'][i] if i < block['ncols'] else None),
                    ('planned', pv), ('actual', av),
                    ('cells', f"{sheet}!{col}{prow['row']}:{col}{arow['row']}"),
                    ('classification', 'two-sided reversal' if (num(pv) and pv < 0 and num(av) and av < 0)
                     else 'one-sided adjustment'),
                    ('workbook_review_type', None)]))
            if (num(pv) and pv != 0) or (num(av) and av != 0):
                act += 1; sc['active_pairs'] += 1
        sc['first_reported_position'] = first
        sc['last_reported_position'] = last
        per_scode[scode] = dict(sc)
    m['planned'] = P
    m['worked'] = W
    m['ratio'] = (P / W) if W != 0 else 'n/a'
    m['worked_minus_planned'] = W - P
    m['zero_planned_worked'] = zpw
    m['zero_planned_worked_pct'] = (zpw / W) if W > 0 else 0
    m['spike_planned'] = spike
    m['spike_pct'] = (spike / P) if P > 0 else 0
    m['negative_pairs'] = neg
    m['active_pairs'] = act
    m['recent_planned'] = rp
    m['recent_worked'] = rw
    m['nonblank_slots'] = nonblank
    m['one_sided_blanks'] = audit['one_sided_blank']
    m['internal_gaps'] = audit['internal_gap']
    m['non_numeric'] = audit['non_numeric']
    m['per_scode'] = per_scode
    m['rating'], m['rating_rule'] = rate(m)
    return m, neg_list


def rate(m, not_comparable=NOT_COMPARABLE):
    """Rating in the workbook's order of evaluation."""
    if m['nonblank_slots'] == 0:
        return 'No evidence', 'entirely blank'
    if m['active_pairs'] == 0:
        return 'No evidence', 'all zero'
    if m['code'] in not_comparable:
        return 'Not comparable', 'indirect code in not-comparable list'
    if m['active_pairs'] < 10 or m['worked'] <= 0:
        return 'Insufficient', '<10 nonzero pairs or no worked hours'
    if (m['zero_planned_worked_pct'] > 0.20 or m['spike_pct'] > 0.50 or m['one_sided_blanks'] > 0
            or m['internal_gaps'] > 0 or m['non_numeric'] > 0):
        return 'High review', '>20% zero-planned worked or >50% W14+36 or audit defect'
    if (m['negative_pairs'] == 0 and m['zero_planned_worked_pct'] <= 0.05 and m['spike_pct'] <= 0.25):
        return 'Good', 'all Good conditions met'
    return 'Review', 'active, fails Good'


def read_review(vals):
    s = vals['610-690 Review']['cells']
    ws = []
    for r in range(37, 99):
        ws.append({'row': r, 'sheet': str(s.get((r, 1))), 'title': s.get((r, 2)),
                   'planned': s.get((r, 3)), 'worked': s.get((r, 4)), 'ratio': s.get((r, 5)),
                   'gap': s.get((r, 6)), 'rating': s.get((r, 7)), 'zpw': s.get((r, 8)),
                   'spike': s.get((r, 9)), 'neg': s.get((r, 10)), 'act': s.get((r, 11)),
                   'rp': s.get((r, 12)), 'rw': s.get((r, 13)), 'rationale': s.get((r, 14))})
    sheets = []
    for r in range(17, 26):
        sheets.append({'row': r, 'sheet': str(s.get((r, 1))), 'scope': s.get((r, 2)),
                       'planned': s.get((r, 3)), 'worked': s.get((r, 4)), 'ratio': s.get((r, 5)),
                       'gap': s.get((r, 6)), 'recent_ratio': s.get((r, 7)), 'zpw': s.get((r, 8)),
                       'spike': s.get((r, 9)), 'neg': s.get((r, 10)), 'active_teams': s.get((r, 11)),
                       'rp': s.get((r, 12)), 'rw': s.get((r, 13)), 'note': s.get((r, 14))})
    scodes = []
    for r in range(29, 34):
        scodes.append({'row': r, 'scode': s.get((r, 1)), 'coverage': s.get((r, 2)),
                       'planned': s.get((r, 3)), 'worked': s.get((r, 4)), 'ratio': s.get((r, 5)),
                       'gap': s.get((r, 6)), 'status': s.get((r, 7)), 'neg': s.get((r, 10)),
                       'act': s.get((r, 11)), 'note': s.get((r, 14))})
    weekly = []
    for r in range(109, 152):
        weekly.append({'row': r, 'week': s.get((r, 1)), 'planned': s.get((r, 2)), 'worked': s.get((r, 3)),
                       'gap': s.get((r, 4)), 'ratio': s.get((r, 5))})
    reg = []
    for r in range(109, 163):
        reg.append({'row': r, 'sheet': str(s.get((r, 8))), 'workstream': s.get((r, 9)), 'scode': s.get((r, 10)),
                    'week': s.get((r, 11)), 'planned': s.get((r, 12)), 'actual': s.get((r, 13)),
                    'cells': s.get((r, 14)), 'type': s.get((r, 15)), 'reason': s.get((r, 16))})
    head = {'planned': s.get((3, 1)), 'worked': s.get((3, 4)), 'ratio': s.get((3, 7)), 'recent_ratio': s.get((3, 10)),
            'timing_text': s.get((7, 1)), 'audit_text': s.get((105, 1)),
            'recent_totals': (s.get((99, 12)), s.get((99, 13)))}
    return head, sheets, scodes, ws, weekly, reg


def close(a, b, tol=1e-9):
    if isinstance(a, str) or isinstance(b, str):
        return a == b
    if a is None or b is None:
        return a == b
    return abs(a - b) <= tol * max(1, abs(a), abs(b))


def compute(B, mode):
    WS, NEG = [], []
    for sh in common.REVIEW_SHEETS:
        for b in B[sh]:
            if b['all_tables']:
                continue
            m, nl = workstream_metrics(sh, b, mode)
            WS.append(m); NEG.extend(nl)
    SH = []
    for sh in common.REVIEW_SHEETS:
        ms = [m for m in WS if m['sheet'] == sh]
        P = sum(m['planned'] for m in ms); W = sum(m['worked'] for m in ms)
        rp = sum(m['recent_planned'] for m in ms); rw = sum(m['recent_worked'] for m in ms)
        zpw = sum(m['zero_planned_worked'] for m in ms)
        SH.append(OrderedDict([
            ('sheet', sh), ('workstreams', len(ms)), ('planned', P), ('worked', W),
            ('ratio', P / W if W else 0), ('worked_minus_planned', W - P),
            ('recent_ratio', rp / rw if rw else 0),
            ('zero_planned_worked_pct', zpw / W if W else 0),
            ('spike_pct', sum(m['spike_planned'] for m in ms) / P if P else 0),
            ('negative_pairs', sum(m['negative_pairs'] for m in ms)),
            ('active_teams', sum(1 for m in ms if m['rating'] != 'No evidence')),
            ('recent_planned', rp), ('recent_worked', rw),
            ('active_pairs', sum(m['active_pairs'] for m in ms))]))
    weekly = []
    for pos in range(1, NSLOTS + 1):
        wp = ww = 0
        for sh in common.REVIEW_SHEETS:
            for b in B[sh]:
                if b['all_tables']:
                    continue
                for scode, prow, arow, p, a in slot_values(b, mode):
                    wp += p[pos - 1] if num(p[pos - 1]) else 0
                    ww += a[pos - 1] if num(a[pos - 1]) else 0
        weekly.append(OrderedDict([('week_slot', pos), ('planned', wp), ('worked', ww),
                                   ('worked_minus_planned', ww - wp), ('ratio', wp / ww if ww else 0)]))
    P = sum(m['planned'] for m in WS); W = sum(m['worked'] for m in WS)
    rp = sum(m['recent_planned'] for m in WS); rw = sum(m['recent_worked'] for m in WS)
    sp = weekly[13]['planned'] + weekly[35]['planned']
    sw = weekly[13]['worked'] + weekly[35]['worked']
    overall = OrderedDict([
        ('workstreams', len(WS)), ('slots', len(WS) * 5 * NSLOTS),
        ('planned', P), ('worked', W), ('ratio', P / W), ('worked_minus_planned', W - P),
        ('recent_slots', list(RECENT)), ('recent_planned', rp), ('recent_worked', rw),
        ('recent_ratio', rp / rw), ('spike_slots', list(SPIKE)),
        ('spike_planned', sp), ('spike_worked', sw), ('spike_share_of_planned', sp / P),
        ('ex_spike_ratio', (P - sp) / (W - sw)),
        ('timing_text_expected', f"W14+W36 account for {sp / P:.1%} of Planned hours. Excluding those weeks, Planned/worked is {(P - sp) / (W - sw):.1%}"),
        ('negative_pairs', len(NEG)),
        ('active_pairs', sum(m['active_pairs'] for m in WS))])
    SC = []
    for sc in ('S036', 'S037', 'S040', 'S041', 'S042'):
        vals_ = [m['per_scode'].get(sc, {}) for m in WS]
        Psc = sum(v.get('planned', 0) for v in vals_); Wsc = sum(v.get('worked', 0) for v in vals_)
        z = sum(v.get('zero_planned_worked', 0) for v in vals_)
        spk = sum(v.get('spike_planned', 0) for v in vals_)
        SC.append(OrderedDict([
            ('scode', sc), ('planned', Psc), ('worked', Wsc), ('ratio', Psc / Wsc if Wsc else 0),
            ('worked_minus_planned', Wsc - Psc),
            ('negative_pairs', sum(v.get('negative_pairs', 0) for v in vals_)),
            ('active_pairs', sum(v.get('active_pairs', 0) for v in vals_)),
            ('zero_planned_worked_pct', z / Wsc if Wsc else 0),
            ('spike_pct', spk / Psc if Psc else 0),
            ('recent_planned', sum(v.get('recent_planned', 0) for v in vals_)),
            ('recent_worked', sum(v.get('recent_worked', 0) for v in vals_)),
            ('first_reported_slot_min', min((v['first_reported_position'] for v in vals_ if v.get('first_reported_position')), default=None)),
            ('last_reported_slot_max', max((v['last_reported_position'] for v in vals_ if v.get('last_reported_position')), default=None))]))
    audit = OrderedDict([
        ('pair_slots', len(WS) * 5 * NSLOTS),
        ('one_sided_blanks', sum(m['one_sided_blanks'] for m in WS)),
        ('internal_gaps', sum(m['internal_gaps'] for m in WS)),
        ('internal_gap_workstreams', sorted({m['code'] for m in WS if m['internal_gaps']})),
        ('non_numeric', sum(m['non_numeric'] for m in WS)),
        ('nonblank_slots', sum(m['nonblank_slots'] for m in WS))])
    return dict(WS=WS, NEG=NEG, SH=SH, weekly=weekly, overall=overall, SC=SC, audit=audit)


WS_COLS = (('planned', 'planned'), ('worked', 'worked'), ('ratio', 'ratio'),
           ('worked_minus_planned', 'gap'), ('zero_planned_worked_pct', 'zpw'),
           ('spike_pct', 'spike'), ('negative_pairs', 'neg'), ('active_pairs', 'act'),
           ('recent_planned', 'rp'), ('recent_worked', 'rw'), ('rating', 'rating'))
SH_COLS = (('planned', 'planned'), ('worked', 'worked'), ('ratio', 'ratio'),
           ('worked_minus_planned', 'gap'), ('recent_ratio', 'recent_ratio'),
           ('zero_planned_worked_pct', 'zpw'), ('spike_pct', 'spike'),
           ('negative_pairs', 'neg'), ('active_teams', 'active_teams'),
           ('recent_planned', 'rp'), ('recent_worked', 'rw'))
SC_COLS = (('planned', 'planned'), ('worked', 'worked'), ('ratio', 'ratio'),
           ('worked_minus_planned', 'gap'), ('negative_pairs', 'neg'), ('active_pairs', 'act'))


def compare(res, review):
    head, rsheets, rscodes, rws, rweekly, rreg = review
    mism = defaultdict(list)
    for m, r in zip(res['WS'], rws):
        for km, kr in WS_COLS:
            if not close(m[km], r[kr], 1e-9):
                mism['workstream.' + km].append((m['code'], m[km], r[kr]))
    for d, r in zip(res['SH'], rsheets):
        for km, kr in SH_COLS:
            if not close(d[km], r[kr], 1e-9):
                mism['sheet.' + km].append((d['sheet'], d[km], r[kr]))
    for d, r in zip(res['SC'], rscodes):
        for km, kr in SC_COLS:
            if not close(d[km], r[kr], 1e-9):
                mism['scode.' + km].append((d['scode'], d[km], r[kr]))
    o = res['overall']
    for km, kr in (('planned', 'planned'), ('worked', 'worked'), ('ratio', 'ratio'), ('recent_ratio', 'recent_ratio')):
        if not close(o[km], head[kr]):
            mism['overall.' + km].append((o[km], head[kr]))
    if o['timing_text_expected'] not in head['timing_text']:
        mism['overall.timing_text'].append(o['timing_text_expected'])
    for w, r in zip(res['weekly'], rweekly):
        if not (close(w['planned'], r['planned']) and close(w['worked'], r['worked'])):
            mism['weekly'].append((w['week_slot'], w['planned'], w['worked'], r['planned'], r['worked']))
    if len(res['NEG']) != len(rreg):
        mism['register.length'].append((len(res['NEG']), len(rreg)))
    for n, r in zip(res['NEG'], rreg):
        same = (n['sheet'] == r['sheet'] and n['workstream'] == r['workstream'] and n['scode'] == r['scode']
                and n['week_position'] == r['week'] and n['planned'] == r['planned'] and n['actual'] == r['actual']
                and n['cells'] == r['cells'])
        if not same:
            mism['register.row'].append((r['row'], n['cells'], r['cells']))
    return mism


def main():
    global RAW_IDX
    import raw_profile, pva_vs_raw
    vals = common.values()
    B = blocks.all_blocks(vals)
    hdr, rows, side = raw_profile.load_rows(vals)
    RAW_IDX = pva_vs_raw.raw_index(rows)
    review = read_review(vals)
    head, rsheets, rscodes, rws, rweekly, rreg = review
    results = {mode: compute(B, mode) for mode in ('workbook', 'snapshot43', 'report')}
    mism = {mode: compare(results[mode], review) for mode in results}
    for mode in results:
        print('=====', mode, 'mismatching fields:', {k: len(v) for k, v in mism[mode].items()})
    for k, v in mism['workbook'].items():
        print('  workbook-mode mismatch', k, v[:12])
    for k, v in mism['snapshot43'].items():
        print('  snapshot43-mode mismatch', k, v[:6])

    # Assemble golden: workbook mode is the base; columns that the Review holds
    # as hard-coded values come from snapshot43 (and are reproduced there).
    wb, sn, rp_ = results['workbook'], results['snapshot43'], results['report']
    for m, ms, mr, r in zip(wb['WS'], sn['WS'], rp_['WS'], rws):
        m['review_row'] = r['row']
        m['active_pairs_snapshot43'] = ms['active_pairs']
        m['negative_pairs_snapshot43'] = ms['negative_pairs']
        m['rating_snapshot43'] = ms['rating']
        m['report_mode'] = {k: mr[k] for k in ('planned', 'worked', 'recent_planned', 'recent_worked',
                                                'internal_gaps', 'active_pairs', 'rating')}
        m['workbook'] = {'rating': r['rating'], 'active_pairs': r['act'], 'negative_pairs': r['neg'],
                         'rationale': r['rationale']}
    for d, ds, r in zip(wb['SH'], sn['SH'], rsheets):
        d['zero_planned_worked_pct_snapshot43'] = ds['zero_planned_worked_pct']
        d['active_teams_snapshot43'] = ds['active_teams']
        d['workbook'] = {k: r[k] for k in ('scope', 'zpw', 'active_teams', 'note')}
        d['spike_pct_workbook_formula'] = (sum(m['planned'] * m['spike_pct'] for m in wb['WS'] if m['sheet'] == d['sheet']) / d['planned']) if d['planned'] else 0
    for d, ds, r in zip(wb['SC'], sn['SC'], rscodes):
        d['active_pairs_snapshot43'] = ds['active_pairs']
        d['negative_pairs_snapshot43'] = ds['negative_pairs']
        d['zero_planned_worked_pct_snapshot43'] = ds['zero_planned_worked_pct']
        d['workbook'] = {'coverage': r['coverage'], 'status': r['status'], 'note': r['note']}
    for n, r in zip(wb['NEG'], rreg):
        n['workbook_review_type'] = r['type']
        n['workbook_reason'] = r['reason']
    ratings = Counter(m['rating'] for m in wb['WS'])
    out = OrderedDict([
        ('source', 'sample-data/Planned_vs_Actual_PSR-Hours_fixed.xlsx'),
        ('generated_by', 'tools/research/A/review_rederive.py'),
        ('definitions', __doc__.strip()),
        ('modes', slot_values.__doc__.strip()),
        ('overall', wb['overall']),
        ('overall_report_mode', rp_['overall']),
        ('per_sheet', wb['SH']),
        ('scode_comparison', wb['SC']),
        ('workstreams', wb['WS']),
        ('rating_counts', dict(ratings)),
        ('weekly_totals', wb['weekly']),
        ('weekly_totals_report_mode', rp_['weekly']),
        ('recent_alternatives', {
            'workbook_slots_40_43': {'planned': wb['overall']['recent_planned'], 'worked': wb['overall']['recent_worked'], 'ratio': wb['overall']['recent_ratio'],
                                     'note': 'slots 40-43 = reports 40-43 on 630..690 but reports 40,41,44,45 on 610/620'},
            'report_index_40_43': {'planned': sum(w['planned'] for w in rp_['weekly'][39:43]), 'worked': sum(w['worked'] for w in rp_['weekly'][39:43]),
                                   'ratio': sum(w['planned'] for w in rp_['weekly'][39:43]) / sum(w['worked'] for w in rp_['weekly'][39:43])},
            'last_4_reported_42_45': {'planned': sum(w['planned'] for w in rp_['weekly'][41:45]), 'worked': sum(w['worked'] for w in rp_['weekly'][41:45]),
                                      'ratio': sum(w['planned'] for w in rp_['weekly'][41:45]) / sum(w['worked'] for w in rp_['weekly'][41:45])}}),
        ('negative_pair_register', wb['NEG']),
        ('slot_audit', wb['audit']),
        ('slot_audit_report_mode', rp_['audit']),
        ('workbook_texts', {'timing': head['timing_text'], 'audit': head['audit_text']}),
        ('reproduction', {mode: {k: [list(map(str, x)) for x in v] for k, v in mism[mode].items()} for mode in mism})])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1, default=str)
    o = wb['overall']
    print('overall', {k: o[k] for k in ('planned', 'worked', 'ratio', 'recent_ratio', 'spike_share_of_planned', 'ex_spike_ratio', 'negative_pairs', 'active_pairs')})
    print('report-mode overall', {k: rp_['overall'][k] for k in ('planned', 'worked', 'ratio', 'recent_ratio', 'spike_share_of_planned', 'ex_spike_ratio')})
    print('ratings', dict(ratings))
    print('audit workbook', dict(wb['audit']))
    print('audit report', dict(rp_['audit']))
    print('audit snapshot', dict(sn['audit']))
    return out


if __name__ == '__main__':
    main()
