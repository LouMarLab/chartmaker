"""Audit the nine '6x0 Project Cumulative Data' sheets: layout, formulas,
cached-value coverage, header labels, and recompute cumulative + shaded-gap
helper rows from the team sheets (positional, like the formulas)."""
import sys, os, re, json
from collections import Counter, OrderedDict
sys.path.insert(0, os.path.dirname(__file__))
import common, blocks

OUT = os.path.join('docs', 'research', 'golden', 'pva-cumulative-sheets.json')


def is_formula(x):
    return (isinstance(x, str) and x.startswith('=')) or hasattr(x, 'text')


def main():
    V = common.values(); F = common.formulas(); B = blocks.all_blocks(V)
    out = OrderedDict()
    # workbook-wide: formula cells without a cached value
    nocache = Counter()
    for sh in V:
        fs = F[sh]['cells']; s = V[sh]['cells']
        for k, x in fs.items():
            if is_formula(x) and s.get(k) is None:
                nocache[sh] += 1
    out['formula_cells_without_cached_value'] = dict(nocache)
    for team in common.REVIEW_SHEETS:
        sh = f'{team} Project Cumulative Data'
        s = V[sh]['cells']; fs = F[sh]['cells']
        info = OrderedDict(); info['dims'] = V[sh]['dims']; info['state'] = V[sh]['state']
        labels = [(r, s[(r, 1)]) for r in range(1, V[sh]['max_row'] + 1) if (r, 1) in s]
        info['column_A'] = [f'A{r}={x}' for r, x in labels]
        hdr_rows = [r for r, x in labels if 'cumulative hours' in str(x)]
        hl = [s.get((hdr_rows[0], c)) for c in range(2, 54)]
        info['header_labels_first_block'] = f"B{hdr_rows[0]}..BA{hdr_rows[0]}: " + ','.join(str(x).replace('Week ', '') for x in hl)
        # recompute
        subs = [b for b in B[team] if not b['all_tables']]
        checks = Counter(); bad = []
        for hr in hdr_rows:
            sc = s[(hr, 1)].split(' ')[0]
            prow = hr + 1; arow = hr + 2
            # helper rows: find rows labelled Gap baseline that reference prow
            helper = []
            for r, x in labels:
                if 'Gap baseline' in str(x):
                    fx = fs.get((r, 2))
                    if isinstance(fx, str) and f'ISNUMBER(B{prow})' in fx:
                        helper = [r, r + 1, r + 2]
            cumP = cumA = 0
            for i in range(52):
                c = 2 + i
                ps = []; as_ = []
                for b in subs:
                    for scode, p, a in blocks.pairs(b):
                        if scode == sc:
                            ps.append(p['values'][i] if i < b['ncols'] else None)
                            as_.append(a['values'][i] if i < b['ncols'] else None)
                cumP += sum(v for v in ps if isinstance(v, (int, float)))
                cumA += sum(v for v in as_ if isinstance(v, (int, float)))
                eP = cumP if any(v is not None for v in ps) else '#N/A'
                eA = cumA if any(v is not None for v in as_) else '#N/A'
                for r, e in ((prow, eP), (arow, eA)):
                    v = s.get((r, c))
                    if v is None:
                        checks['cached_missing'] += 1
                    elif v == e:
                        checks['match'] += 1
                    else:
                        checks['mismatch'] += 1; bad.append((common.ref(r, c), v, e))
                if helper:
                    if isinstance(eP, (int, float)) and isinstance(eA, (int, float)):
                        exp = (min(eP, eA), max(eP - eA, 0), max(eA - eP, 0))
                    else:
                        exp = ('#N/A',) * 3
                    for r, e in zip(helper, exp):
                        v = s.get((r, c))
                        if v is None:
                            checks['helper_cached_missing'] += 1
                        elif v == e:
                            checks['helper_match'] += 1
                        else:
                            checks['helper_mismatch'] += 1; bad.append((common.ref(r, c), v, e))
            info.setdefault('blocks', []).append({'scode': sc, 'header_row': hr, 'planned_row': prow, 'actual_row': arow,
                                                  'helper_rows': helper})
        info['recompute'] = dict(checks)
        info['recompute_mismatch_examples'] = bad[:10]
        info['formula_examples'] = {k: (fs.get((r, 2)).text if hasattr(fs.get((r, 2)), 'text') else fs.get((r, 2)))
                                    for k, r in (('planned', info['blocks'][0]['planned_row']),
                                                 ('helper1', info['blocks'][0]['helper_rows'][0] if info['blocks'][0]['helper_rows'] else None))
                                    if r}
        out[sh] = info
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1, default=str)
    print(out['formula_cells_without_cached_value'])
    for k, v in out.items():
        if k.endswith('Data'):
            print(k, v['dims'], v['state'], 'blocks', [(b['scode'], b['header_row'], b['helper_rows']) for b in v['blocks']])
            print('   header', v['header_labels_first_block'][:200])
            print('   recompute', v['recompute'], v['recompute_mismatch_examples'][:3])


if __name__ == '__main__':
    main()
