"""Structural audit of team sheets 610..700: block geometry, cell-kind counts,
formula patterns, hard-coded total cells, totals reconciliation (PVA-15/24),
week-header traps (PVA-14).  Prints aggregates and cell references only."""
import sys, os, re, json
from collections import Counter, defaultdict, OrderedDict
sys.path.insert(0, os.path.dirname(__file__))
import common, blocks

OUT = os.path.join('docs', 'research', 'golden', 'pva-team-sheets.json')


def is_formula(x):
    return (isinstance(x, str) and x.startswith('=')) or hasattr(x, 'text')


def ftext(x):
    return x.text if hasattr(x, 'text') else x


def norm_formula(fx, r0):
    """Replace row numbers relative to r0 and column letters to get a pattern."""
    return re.sub(r'\$?[A-Z]{1,3}\$?(\d+)', lambda m: 'R[%+d]' % (int(m.group(1)) - r0), fx)


def excel_total(vals):
    nums = [v for v in vals if v is not None]
    if not nums:
        return '#N/A'
    return sum(v for v in nums if isinstance(v, (int, float)))


def main():
    V = common.values(); F = common.formulas()
    B = blocks.all_blocks(V)
    report = OrderedDict()
    for sh in common.TEAM_SHEETS:
        s = V[sh]['cells']; fs = F[sh]['cells']
        bl = B[sh]
        info = OrderedDict()
        info['dimensions'] = V[sh]['dims']
        info['B1'] = s.get((1, 2))
        subs = [b for b in bl if not b['all_tables']]
        at = [b for b in bl if b['all_tables']]
        info['sub_team_blocks'] = len(subs)
        info['block_header_rows'] = [b['header_row'] for b in subs]
        info['block_spacing'] = sorted(set(subs[i + 1]['header_row'] - subs[i]['header_row'] for i in range(len(subs) - 1)))
        info['all_tables_header_row'] = at[0]['header_row'] if at else None
        info['all_tables_offset_from_last_block'] = at[0]['header_row'] - subs[-1]['header_row'] if at else None
        info['week_columns'] = f"D..{subs[0]['last_col']} ({subs[0]['ncols']})"
        info['block_kinds'] = dict(Counter(b['kind'] for b in subs))
        # row layout signature
        sigs = Counter(tuple((r['b'], r['c']) for r in b['rows']) for b in subs)
        info['row_layouts'] = [{'count': n, 'rows': [list(x) for x in sig]} for sig, n in sigs.items()]
        # header label irregularities
        traps = []
        for b in bl:
            nums = blocks.label_numbers(b['labels'])
            if nums != list(range(1, len(nums) + 1)):
                bad = [(i + 1, n) for i, n in enumerate(nums) if n != i + 1]
                missing = sorted(set(range(1, 53)) - set(nums))
                traps.append({'header_row': b['header_row'], 'title': b['title'],
                              'labels_at_positions': f"positions {bad[0][0]}..{bad[-1][0]} labelled {bad[0][1]}..{bad[-1][1]}",
                              'missing_labels': missing,
                              'cells': f"{sh}!{common.ref(b['header_row'], 3 + bad[0][0])}:{common.ref(b['header_row'], 3 + bad[-1][0])}"})
        info['week_label_traps'] = traps
        # cell kinds in S-code rows (within week columns)
        kinds = {'Planned': Counter(), 'Actual': Counter()}
        for b in subs:
            for sc, p, a in blocks.pairs(b):
                for which, row in (('Planned', p), ('Actual', a)):
                    for v in row['values']:
                        kinds[which][common.kind(v)] += 1
        info['scode_cell_kinds'] = {k: dict(v) for k, v in kinds.items()}
        # S-code presence and leading/trailing pattern
        span = defaultdict(Counter)
        for b in subs:
            for sc, p, a in blocks.pairs(b):
                idx = [i + 1 for i, v in enumerate(p['values']) if v is not None] + \
                      [i + 1 for i, v in enumerate(a['values']) if v is not None]
                span[sc][(min(idx), max(idx)) if idx else None] += 1
        info['scode_first_last_position'] = {sc: {str(k): n for k, n in v.items()} for sc, v in span.items()}
        # total rows: formulas / hard-coded / #N/A, reconciliation
        tot = Counter(); hard = []; recon = []; fpat = Counter()
        for b in subs:
            prow_rows = [r for r in b['rows'] if r['c'] == 'Planned']
            arow_rows = [r for r in b['rows'] if r['c'] == 'Actual']
            for r in b['rows']:
                if r['c'] in ('Total Planned', 'Total Actual'):
                    det = prow_rows if r['c'] == 'Total Planned' else arow_rows
                    for i, v in enumerate(r['values']):
                        c = 4 + i
                        fx = fs.get((r['row'], c))
                        tot[(r['c'], common.kind(v))] += 1
                        if fx is not None and not is_formula(fx):
                            hard.append(common.ref(r['row'], c))
                        elif fx is not None:
                            fpat[norm_formula(re.sub(r'\b[A-Z]{1,3}(?=\$?\d)', 'X', ftext(fx)), b['header_row'])] += 1
                        exp = excel_total([d['values'][i] for d in det])
                        if not (exp == v or (isinstance(exp, (int, float)) and isinstance(v, (int, float)) and abs(exp - v) <= 0.5)):
                            recon.append((common.ref(r['row'], c), v, exp))
        info['block_total_cells'] = {f'{a}/{k}': n for (a, k), n in sorted(tot.items())}
        info['block_total_hardcoded_cells'] = hard
        info['block_total_formula_patterns'] = [{'n': n, 'pattern': p[:220]} for p, n in fpat.most_common(4)]
        info['block_total_recon_mismatches'] = recon[:40]
        info['block_total_recon_mismatch_count'] = len(recon)
        # ALL TABLES reconciliation (PVA-15/24)
        if at:
            a = at[0]
            rows = {r['b']: r for r in a['rows']}
            info['all_tables_rows'] = [r['b'] for r in a['rows']]
            atk = Counter(); arecon = []; ahard = []
            cumP = cumA = 0
            for i in range(a['ncols']):
                c = 4 + i
                ps = [r['values'][i] for b in subs for r in b['rows'] if r['c'] == 'Planned']
                as_ = [r['values'][i] for b in subs for r in b['rows'] if r['c'] == 'Actual']
                eP, eA = excel_total(ps), excel_total(as_)
                if isinstance(eP, (int, float)):
                    cumP += eP
                if isinstance(eA, (int, float)):
                    cumA += eA
                for lab, exp in (('Total Planned', eP), ('Total Actual', eA),
                                 ('Cumulative Planned', cumP if isinstance(eP, (int, float)) else '#N/A'),
                                 ('Cumulative Actual', cumA if isinstance(eA, (int, float)) else '#N/A')):
                    r = rows[lab]; v = r['values'][i]
                    atk[(lab, common.kind(v))] += 1
                    fx = fs.get((r['row'], c))
                    if fx is not None and not is_formula(fx):
                        ahard.append(common.ref(r['row'], c))
                    if not (exp == v or (isinstance(exp, (int, float)) and isinstance(v, (int, float)) and abs(exp - v) <= 0.5)):
                        arecon.append((common.ref(r['row'], c), v, exp))
            info['all_tables_cells'] = {f'{a_}/{k}': n for (a_, k), n in sorted(atk.items())}
            info['all_tables_hardcoded_cells'] = ahard
            info['all_tables_recon_mismatches'] = arecon[:20]
            info['all_tables_recon_mismatch_count'] = len(arecon)
            info['all_tables_formulas'] = {lab: ftext(fs.get((rows[lab]['row'], 4))) for lab in rows}
            # PVA-13: rebuild the broken 'Weeks actual > planned' KPI (BH9/BJ9)
            tp = rows['Total Planned']['values']; ta = rows['Total Actual']['values']
            num = lambda v: isinstance(v, (int, float))
            gt = [num(ta[i]) and ta[i] > (tp[i] if num(tp[i]) else 0) for i in range(a['ncols'])]
            reported = [i for i in range(a['ncols']) if num(ta[i])]
            longest = cur = 0
            for i in reported:
                cur = cur + 1 if gt[i] else 0
                longest = max(longest, cur)
            cur = 0
            for i in reversed(reported):
                if gt[i]:
                    cur += 1
                else:
                    break
            last = max([i for i in range(a['ncols']) if num(tp[i])], default=None)
            sub_labels = blocks.label_numbers(subs[0]['labels'])
            info['kpi_rebuild'] = {
                'weeks_actual_gt_planned': sum(gt), 'weeks_with_actual': len(reported),
                'longest_streak_actual_gt_planned': longest, 'current_streak_actual_gt_planned': cur,
                'latest_week_label_on_all_tables_header': a['labels'][last] if last is not None else None,
                'latest_position': last + 1 if last is not None else None,
                'latest_report_index_by_subblock_label': sub_labels[last] if last is not None else None}
        # dashboard area
        dash = OrderedDict()
        for (r, c), x in sorted(s.items()):
            if c >= 54 and r <= 12:
                fx = fs.get((r, c))
                dash[common.ref(r, c)] = {'value': x if not isinstance(x, float) else round(x, 6),
                                          'formula': ftext(fx) if is_formula(fx) else None}
        info['dashboard_cells'] = dash
        # other cells beyond the week columns (anything not in blocks / dashboard)
        maxc = 3 + subs[0]['ncols']
        stray = [common.ref(r, c) for (r, c) in s if c > maxc and (r > 12 or c < 56)]
        info['stray_cells_right_of_blocks'] = sorted(stray)[:30]
        info['stray_cell_count'] = len(stray)
        report[sh] = info
    with open(OUT, 'w') as f:
        json.dump(report, f, indent=1, default=str)
    for sh, info in report.items():
        print('==', sh, {k: info[k] for k in ('dimensions', 'sub_team_blocks', 'block_header_rows', 'block_spacing',
                                             'all_tables_header_row', 'all_tables_offset_from_last_block', 'week_columns', 'block_kinds')})
        print('   layouts:', [(l['count'], len(l['rows'])) for l in info['row_layouts']])
        print('   traps:', info['week_label_traps'][:1], 'n=', len(info['week_label_traps']))
        print('   kinds:', info['scode_cell_kinds'])
        print('   spans:', info['scode_first_last_position'])
        print('   totals:', info['block_total_cells'], 'hard:', len(info['block_total_hardcoded_cells']), info['block_total_hardcoded_cells'][:6],
              'recon:', info['block_total_recon_mismatch_count'], info['block_total_recon_mismatches'][:3])
        print('   total formula patterns:', info['block_total_formula_patterns'][:2])
        print('   ALL:', info.get('all_tables_cells'), 'hard:', info.get('all_tables_hardcoded_cells', [])[:6],
              'recon:', info.get('all_tables_recon_mismatch_count'), info.get('all_tables_recon_mismatches', [])[:3])
        print('   kpi:', info.get('kpi_rebuild'))
        print('   stray:', info['stray_cell_count'], info['stray_cells_right_of_blocks'][:5])


if __name__ == '__main__':
    main()
