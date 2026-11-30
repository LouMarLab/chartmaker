"""Classify the 237 charts into recurring kinds, list the distinct styling
values per kind, and validate that each chart's series refs point at the
block / rows its title names.  Reads docs/research/golden/pva-charts.json
(produced by chart_inventory.py) and the workbook cell cache."""
import sys, os, re, json
from collections import Counter, defaultdict, OrderedDict
sys.path.insert(0, os.path.dirname(__file__))
import common, blocks

IN = os.path.join('docs', 'research', 'golden', 'pva-charts.json')
OUT = os.path.join('docs', 'research', 'golden', 'pva-chart-patterns.json')


def kind(c):
    t = c['title'] or ''
    g = [x['type'] for x in c['groups']]
    if g == ['barChart', 'lineChart']:
        return 'K4 S-code cumulative shaded-gap (stacked col + lines)'
    if 'all tables, weekly' in t:
        return 'K2 ALL TABLES weekly' + (' (700, planned only)' if c['sheet'] == '700' or len(c['groups'][0]['series']) == 1 else '')
    if 'all tables, cumulative' in t:
        return 'K3 ALL TABLES cumulative' + (' (700, planned only)' if c['sheet'] == '700' or len(c['groups'][0]['series']) == 1 else '')
    if 'Planned vs Actual' in t:
        return 'K1 sub-team weekly' + (' (700, planned only)' if len(c['groups'][0]['series']) == 1 else '')
    return 'other'


def parse_ref(r):
    m = re.match(r"^'?(.+?)'?!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$", r or '')
    return (m.group(1), m.group(2), int(m.group(3)), m.group(4), int(m.group(5))) if m else None


def main():
    d = json.load(open(IN))
    V = common.values(); B = blocks.all_blocks(V)
    block_at = {}
    for sh, bl in B.items():
        for b in bl:
            for r in range(b['header_row'], b['header_row'] + 13):
                block_at[(sh, r)] = b
    kinds = defaultdict(list)
    for c in d['charts']:
        kinds[kind(c)].append(c)
    summary = OrderedDict()
    issues = []
    for k, cs in sorted(kinds.items()):
        st = defaultdict(Counter)
        for c in cs:
            st['sheet'][c['sheet']] += 1
            st['size_px'][str(c['size_px'])] += 1
            st['title_font_pt'][c['title_font_pt']] += 1
            st['style/roundedCorners'][f"{c['style']}/{c['roundedCorners']}"] += 1
            st['dispBlanksAs'][c['dispBlanksAs']] += 1
            st['legend'][json.dumps(c['legend'], sort_keys=True)] += 1
            st['chart_area'][json.dumps(c['chart_area'], sort_keys=True)] += 1
            st['plot_area'][json.dumps(c['plot_area'], sort_keys=True)] += 1
            for g in c['groups']:
                st['group'][f"{g['type']} grouping={g['grouping']} barDir={g['barDir']} gap={g['gapWidth']} overlap={g['overlap']} varyColors={g['varyColors']} marker={g['marker']} {g['axis_group']}"] += 1
                if g.get('upDownBars'):
                    st['upDownBars'][json.dumps(g['upDownBars'], sort_keys=True)] += 1
                for s in g['series']:
                    st['series'][f"{s['name']} | {json.dumps(s['style'], sort_keys=True)} | marker={json.dumps(s['marker'], sort_keys=True)} | smooth={s['smooth']}"] += 1
                    if s['dLbls'] and s['dLbls']['show']:
                        st['series_dLbls'][json.dumps(s['dLbls'])] += 1
                if g['dLbls'] and g['dLbls']['show']:
                    st['group_dLbls'][json.dumps(g['dLbls'])] += 1
            for a in c['axes'].values():
                st['axis'][json.dumps({k2: a[k2] for k2 in ('type', 'pos', 'deleted', 'numFmt', 'sourceLinked', 'min', 'max', 'majorGridlines', 'gridline', 'title', 'crosses', 'crossBetween', 'tickLblSkip', 'majorTickMark', 'label_rot', 'font_pt', 'line')}, sort_keys=True)] += 1
            # validation of refs
            t = c['title'] or ''
            m = re.match(r'^(\d{3})', t)
            for g in c['groups']:
                for s in g['series']:
                    pr = parse_ref(s['val']); cr = parse_ref(s['cat'])
                    if not pr:
                        continue
                    sh, c1, r1, c2, r2 = pr
                    if r1 != r2:
                        issues.append((c['chart_part'], 'multi-row val ref', s['val']))
                    if sh in B:
                        b = block_at.get((sh, r1))
                        if b is None:
                            issues.append((c['chart_part'], 'val ref outside any block', s['val']))
                            continue
                        if k.startswith('K1') and m and b['code'] != m.group(1):
                            issues.append((c['chart_part'], f"title {m.group(1)} but val ref in block {b['code']}", s['val'], c['sheet'], c['anchor']))
                        if (k.startswith('K2') or k.startswith('K3')) and not b['all_tables']:
                            issues.append((c['chart_part'], 'ALL TABLES chart not on ALL TABLES row', s['val']))
                        if (k.startswith('K2') or k.startswith('K3')) and m and sh != m.group(1):
                            issues.append((c['chart_part'], f'title team {m.group(1)} but refs sheet {sh}', c['sheet'], c['anchor']))
                        if cr and cr[2] != b['header_row']:
                            issues.append((c['chart_part'], 'cat ref not the block header row', s['cat']))
                        # range covers all week columns of the block?
                        exp_last = b['last_col']
                        if c2 != exp_last:
                            issues.append((c['chart_part'], f'val ref ends at {c2}, block ends at {exp_last}', s['val']))
                        if k.startswith('K1') and s['name'] and 'Planned' in s['name'] and b['rows'][r1 - b['header_row'] - 1]['c'] != 'Total Planned':
                            issues.append((c['chart_part'], 'Planned series not on Total Planned row', s['val']))
        summary[k] = {'count': len(cs), 'charts': [c['chart_part'] for c in cs],
                      'distinct': {kk: dict(vv.most_common()) for kk, vv in st.items()}}
    # placement checks for TEMP Dashboard: chart's team vs band label in column A
    td = V['TEMP Dashboard']['cells']
    bands = sorted((r, str(td[(r, 1)])) for (r, c) in td if c == 1)
    for c in d['charts']:
        if c['sheet'] != 'TEMP Dashboard':
            continue
        row = int(re.match(r'[A-Z]+(\d+)', c['anchor']).group(1))
        band = [lab for r, lab in bands if r <= row][-1] if [lab for r, lab in bands if r <= row] else None
        refs = {parse_ref(s['val'])[0] for g in c['groups'] for s in g['series'] if parse_ref(s['val'])}
        team = {x.split(' ')[0] for x in refs}
        if band and band[:3].isdigit() and team != {band}:
            issues.append((c['chart_part'], f'TEMP Dashboard band {band} holds chart for {sorted(team)}', c['anchor'], c['title'][:50]))
    out = {'kinds': summary, 'issues': issues}
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1, default=str)
    for k, v in summary.items():
        print('==', k, v['count'])
        for kk, vv in v['distinct'].items():
            print('   ', kk, ':', list(vv.items())[:6])
    print('ISSUES', len(issues))
    for i in issues:
        print('  ', i)


if __name__ == '__main__':
    main()
