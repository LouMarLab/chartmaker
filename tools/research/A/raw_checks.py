"""Hierarchy, roll-up, period-vs-cumulative, Prod% and name-drift checks on
'Raw Data (Parsed)', plus the team code -> name/class union across sources.
Writes docs/research/golden/pva-raw-checks.json (aggregates + codes/names only)."""
import sys, os, re, json
from collections import Counter, defaultdict, OrderedDict
sys.path.insert(0, os.path.dirname(__file__))
import common, raw_profile, blocks

OUT = os.path.join('docs', 'research', 'golden', 'pva-raw-checks.json')


def main():
    V = common.values()
    hdr, rows, side = raw_profile.load_rows(V)
    out = OrderedDict()
    # 1. level -> filled columns
    filled = defaultdict(Counter); nlev = Counter()
    for r in rows:
        nlev[r['Level']] += 1
        for h in hdr.values():
            if r.get(h) is not None:
                filled[r['Level']][h] += 1
    out['level_counts'] = dict(nlev)
    out['level_filled_columns'] = {lv: {h: f"{n}/{nlev[lv]}" for h, n in c.items()} for lv, c in filled.items()}
    # 2. category / group pairs
    out['category_pairs'] = {f"{k[0]}|{k[1]}": n for k, n in Counter((r['Category No'], r['Category']) for r in rows if r['Level'] != 'Yard Total').items()}
    out['group_pairs'] = {f"{k[0]}|{k[1]}|{k[2]}": n for k, n in Counter((r['Category No'], r['Group No'], r['Group']) for r in rows if r['Group No'] is not None).items()}
    out['class_by_category'] = {f"{k[0]}|{k[1]}|{k[2]}|{k[3]}": n for k, n in Counter((r['Level'], r['Category'], r['Class'], r['Class Basis']) for r in rows).items()}
    out['code_level_codes_by_category'] = {cat: sorted({r['Code'] for r in rows if r['Level'] == 'Code' and r['Category'] == cat}) for cat in sorted({r['Category'] for r in rows if r['Level'] == 'Code'})}
    out['group_level_codes'] = sorted({(r['Code'], r['Group No']) for r in rows if r['Level'] == 'Group'})
    out['category_level_codes'] = sorted({(r['Code'], r['Category No'], r['Category']) for r in rows if r['Level'] == 'Category'})
    out['derived_rows'] = [{'row': r['_row'], 'week': r['Week'], 'ship': r['Ship'], 'code': r['Code'], 'note': r['Note']} for r in rows if r['Derived']]
    out['coordinator_rows_by_level'] = dict(Counter(r['Level'] for r in rows if r['Coordinator']))
    out['blank_description_rows'] = dict(Counter((r['Level'], r['Code']) for r in rows if r['Description'] is None).most_common(10)) if False else \
        {f"{k[0]}|{k[1]}": n for k, n in Counter((r['Level'], r['Code']) for r in rows if r['Description'] is None).most_common(15)}
    # 3. roll-up checks (PVA-18)
    key = lambda r: (r['Week'], r['Ship'])
    code_by = defaultdict(list); grp_by = {}; cat_by = {}; yard = {}
    for r in rows:
        if r['Level'] == 'Code':
            code_by[(key(r), r['Category No'], r['Group No'])].append(r)
        elif r['Level'] == 'Group':
            grp_by[(key(r), r['Category No'], r['Group No'], r['Category'])] = r
        elif r['Level'] == 'Category':
            cat_by[(key(r), r['Category No'], r['Category'])] = r
        else:
            yard[key(r)] = r
    def s(rs, f):
        return sum(x[f] for x in rs if isinstance(x[f], (int, float)))
    roll = Counter(); ex = []
    for (k, cno, gno, cat), g in grp_by.items():
        cs = [x for x in code_by.get((k, cno, gno), []) if x['Category'] == cat]
        for f in ('Period Actual', 'Period Progress', 'Overall Actual', 'Overall Progress'):
            if not cs:
                roll[('group<-codes', f, 'no codes')] += 1; continue
            dlt = abs(s(cs, f) - (g[f] or 0))
            ok = dlt <= 1
            roll[('group<-codes', f, 'ok' if ok else ('diff<=3' if dlt <= 3 else 'diff>3'))] += 1
            if not ok and len(ex) < 15:
                ex.append(('group', k, cat, gno, f, 'delta', s(cs, f) - (g[f] or 0)))
    # category <- groups (or codes when category has no groups)
    for (k, cno, cat), c in cat_by.items():
        gs = [g for (kk, cn, gn, ct), g in grp_by.items() if kk == k and ct == cat]
        src = gs if gs else [x for (kk, cn, gn), xs in code_by.items() if kk == k and cn == cno for x in xs if x['Category'] == cat]
        for f in ('Period Actual', 'Period Progress', 'Overall Actual', 'Overall Progress'):
            if not src:
                roll[('category<-children', f, 'no children')] += 1; continue
            dlt = abs(s(src, f) - (c[f] or 0))
            ok = dlt <= 1
            roll[('category<-children', f, 'ok' if ok else ('diff<=3' if dlt <= 3 else 'diff>3'))] += 1
            if not ok and len(ex) < 30:
                ex.append(('category', k, cat, f, 'delta', s(src, f) - (c[f] or 0), 'groups' if gs else 'codes'))
    out['rollup_checks'] = {'|'.join(k): n for k, n in sorted(roll.items())}
    out['rollup_diff_examples'] = ex
    # categories vs yard total: which categories sum to yard total?
    yt = Counter(); yex = []
    for k, y in yard.items():
        cats = [c for (kk, cn, ct), c in cat_by.items() if kk == k]
        names = sorted({c['Category'] for c in cats})
        for f in ('Period Actual', 'Period Progress', 'Overall Actual', 'Overall Progress'):
            # PRODUCTION TOTAL (DIRECT)/(INDIRECT) are likely sub-totals of PRODUCTION TOTAL
            # Yard Total = all categories except FIXED PRICE LABOR CONTRACTS and
            # PRODUCTION TOTAL (INDIRECT) (found by subset search); tolerance 3 h
            top = [c for c in cats if c['Category'] not in ('FIXED PRICE LABOR CONTRACTS', 'PRODUCTION TOTAL (INDIRECT)')]
            ok = abs(s(top, f) - (y[f] or 0)) <= 3
            yt[(f, 'ok' if ok else 'diff')] += 1
            if not ok and len(yex) < 8:
                yex.append((k, f, 'delta', s(top, f) - (y[f] or 0), names))
    out['yard_total_checks'] = {'|'.join(k): n for k, n in yt.items()}
    out['yard_total_diff_examples'] = yex
    # 4. period vs cumulative (PVA-19) on Code rows, by ship+code(+category)
    series = defaultdict(dict)
    for r in rows:
        if r['Level'] == 'Code':
            series[(r['Ship'], r['Category'], r['Code'])][r['Week']] = r
    pc = Counter(); pex = []
    for k, wk in series.items():
        for w in sorted(wk):
            if w - 1 in wk:
                for per, ovl in (('Period Actual', 'Overall Actual'), ('Period Progress', 'Overall Progress')):
                    a, b, p = wk[w][ovl], wk[w - 1][ovl], wk[w][per]
                    if not all(isinstance(x, (int, float)) for x in (a, b, p)):
                        pc[(per, 'n/a')] += 1; continue
                    dlt = abs((a - b) - p)
                    ok = dlt <= 1
                    pc[(per, 'ok' if ok else ('diff<=3' if dlt <= 3 else 'diff>3'))] += 1
                    if not ok and len(pex) < 20:
                        pex.append((k, w, per, 'delta', (a - b) - p))
    out['period_vs_cumulative'] = {'|'.join(k): n for k, n in pc.items()}
    out['period_vs_cumulative_examples'] = pex
    # 5. Prod % recompute (PVA-20)
    pp = Counter(); comp = Counter()
    for r in rows:
        for pf, af, gf in (('Overall Prod %', 'Overall Actual', 'Overall Progress'), ('Period Prod %', 'Period Actual', 'Period Progress')):
            a, g, p = r[af], r[gf], r[pf]
            if isinstance(p, (int, float)) and isinstance(a, (int, float)) and a:
                pp[(pf, 'ok' if abs(round(g / a * 100, 1) - p) <= 0.051 else 'diff')] += 1
            elif p is None and isinstance(a, (int, float)) and a:
                pp[(pf, 'blank but computable')] += 1
            elif isinstance(p, (int, float)) and (a in (0, None)):
                pp[(pf, 'value with zero/blank actual')] += 1
        if isinstance(r['% Comp'], (int, float)) and r['% Comp'] > 100:
            comp['>100'] += 1
    for k, wk in series.items():
        prev = None
        for w in sorted(wk):
            c = wk[w]['% Comp']
            if isinstance(c, (int, float)) and isinstance(prev, (int, float)) and c < prev - 1e-9:
                comp['decreasing week-to-week'] += 1
            prev = c if c is not None else prev
    out['prod_pct_checks'] = {'|'.join(k): n for k, n in pp.items()}
    out['pct_comp_checks'] = dict(comp)
    # 6. name drift + team code union
    desc = defaultdict(lambda: defaultdict(set))
    for r in rows:
        if r['Level'] == 'Code' and r['Code']:
            desc[r['Code']][r['Description']].add((r['Ship'], r['Week']))
    drift = {}
    for code, ds in desc.items():
        if len(ds) > 1:
            drift[code] = {str(d): {'ships': sorted({s for s, w in v}), 'weeks': f"{min(w for s, w in v)}..{max(w for s, w in v)}", 'n_rows': len(v)} for d, v in ds.items()}
    out['name_drift_raw'] = drift
    cls = defaultdict(Counter)
    for r in rows:
        if r['Level'] == 'Code' and r['Code']:
            cls[r['Code']][(r['Class'], r['Class Basis'], r['Category'], r['Group No'])] += 1
    B = blocks.all_blocks(V)
    sheet_names = {}
    for sh, bl in B.items():
        for b in bl:
            if b['code'] and not b['all_tables']:
                sheet_names[b['code']] = {'sheet': sh, 'title': b['title'], 'kind': b['kind'], 'cell': f"{sh}!B{b['header_row']}"}
    rv = V['610-690 Review']['cells']
    review_names = {str(rv[(r, 2)])[:3]: rv[(r, 2)] for r in range(37, 99)}
    codes = sorted(set(desc) | set(sheet_names), key=lambda x: (len(x), x))
    teams = []
    for c in codes:
        latest = None
        if c in desc:
            latest = max(desc[c].items(), key=lambda kv: max(w for s, w in kv[1]))[0]
        teams.append(OrderedDict([
            ('code', c), ('raw_descriptions', sorted(str(d) for d in desc.get(c, {}))),
            ('latest_raw_description', latest),
            ('raw_class', sorted({f"{k[0]} ({k[1]})" for k in cls.get(c, {})})),
            ('raw_category', sorted({str(k[2]) for k in cls.get(c, {})})),
            ('raw_group_no', sorted({str(k[3]) for k in cls.get(c, {})})),
            ('team_sheet', sheet_names.get(c)),
            ('review_name', review_names.get(c)),
            ('sheet_name_differs_from_raw', bool(c in sheet_names and c in desc and
                                                  re.sub(r'^\d{3}\s*-?\s*', '', sheet_names[c]['title']).strip().lower()
                                                  not in [str(d).strip().lower() for d in desc[c]]))]))
    out['teams'] = teams
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1, default=str)
    for k in ('level_counts', 'coordinator_rows_by_level', 'rollup_checks', 'yard_total_checks', 'period_vs_cumulative', 'prod_pct_checks', 'pct_comp_checks'):
        print(k, out[k])
    print('rollup ex', out['rollup_diff_examples'][:8])
    print('yard ex', out['yard_total_diff_examples'][:3])
    print('pvc ex', out['period_vs_cumulative_examples'][:5])
    print('drift', json.dumps(drift, indent=0)[:3000])
    print('sheet-vs-raw name differences:', [(t['code'], t['team_sheet']['title'], t['raw_descriptions']) for t in teams if t['sheet_name_differs_from_raw']])
    print('codes on sheets not in raw:', [c for c in sheet_names if c not in desc])


if __name__ == '__main__':
    main()
