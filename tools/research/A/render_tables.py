"""Render markdown tables for docs/research/A-pva-workbook.md from the golden
JSON files (derived aggregates only).  Prints to stdout."""
import json, os, sys
from collections import Counter, defaultdict

G = os.path.join('docs', 'research', 'golden')


def load(n):
    return json.load(open(os.path.join(G, n)))


def pct(x):
    return f"{x * 100:.2f}%" if isinstance(x, (int, float)) else str(x)


def r4(x):
    return f"{x:.4f}" if isinstance(x, float) else str(x)


def main(which):
    if which == 'workstreams':
        d = load('pva-review.json')
        print('| Review row | Sheet | Workstream | Planned | Worked | P/W | W−P | 0-Planned worked % | W14+36 % | Neg pairs | Active pairs (wb = snapshot W1–43) | Active pairs (all 45 wks) | W40–43 P / W | Rating | Rule fired |')
        print('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|')
        for m in d['workstreams']:
            print(f"| {m['review_row']} | {m['sheet']} | {m['title']} | {m['planned']:,} | {m['worked']:,} | {r4(m['ratio'])} | {m['worked_minus_planned']:,} | {pct(m['zero_planned_worked_pct'])} | {pct(m['spike_pct'])} | {m['negative_pairs']} | {m['active_pairs_snapshot43']} | {m['active_pairs']} | {m['recent_planned']:,} / {m['recent_worked']:,} | {m['rating']} | {m['rating_rule']} |")
    elif which == 'sheets':
        d = load('pva-review.json')
        print('| Sheet | Scope | Planned | Worked | P/W | W−P | Recent ratio | 0-Planned worked % (wb, snapshot W1–43) | same, all weeks | W14+36 % | Neg pairs | Active teams | W40–43 P | W40–43 W |')
        print('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
        for s in d['per_sheet']:
            print(f"| {s['sheet']} | {s['workstreams']} workstreams | {s['planned']:,} | {s['worked']:,} | {r4(s['ratio'])} | {s['worked_minus_planned']:,} | {r4(s['recent_ratio'])} | {pct(s['zero_planned_worked_pct_snapshot43'])} | {pct(s['zero_planned_worked_pct'])} | {pct(s['spike_pct'])} | {s['negative_pairs']} | {s['active_teams']} | {s['recent_planned']:,} | {s['recent_worked']:,} |")
    elif which == 'scodes':
        d = load('pva-review.json')
        print('| S-code | Planned | Worked | P/W | W−P | Neg pairs | Active pairs (wb, W1–43) | Active pairs (all wks) | 0-Planned worked % | W14+36 % | W40–43 P / W | first–last slot | Workbook status |')
        print('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|')
        for s in d['scode_comparison']:
            print(f"| {s['scode']} | {s['planned']:,} | {s['worked']:,} | {r4(s['ratio'])} | {s['worked_minus_planned']:,} | {s['negative_pairs']} | {s['active_pairs_snapshot43']} | {s['active_pairs']} | {pct(s['zero_planned_worked_pct'])} | {pct(s['spike_pct'])} | {s['recent_planned']:,} / {s['recent_worked']:,} | {s['first_reported_slot_min']}–{s['last_reported_slot_max']} | {s['workbook']['status']} |")
    elif which == 'register':
        d = load('pva-review.json')
        print('| # | Sheet | Workstream | S-code | Slot | Planned | Actual | Cells | Class (rule) |')
        print('|---:|---|---|---|---:|---:|---:|---|---|')
        for i, n in enumerate(d['negative_pair_register'], 1):
            print(f"| {i} | {n['sheet']} | {n['code']} | {n['scode']} | {n['week_position']} | {n['planned']} | {n['actual']} | `{n['cells']}` | {n['classification']} |")
    elif which == 'weekly':
        d = load('pva-review.json')
        print('| Slot | Planned | Worked | P/W |')
        print('|---:|---:|---:|---:|')
        for w in d['weekly_totals'][:45]:
            print(f"| {w['week_slot']} | {w['planned']:,} | {w['worked']:,} | {r4(w['ratio'])} |")
    elif which == 'calendar':
        d = load('pva-calendar.json')
        print('| Idx | Label | ISO week(s) | Mon | Sun | Report date | Day | +days | Ships (long table) |')
        print('|---:|---|---|---|---|---|---|---:|---|')
        for c in d['calendar']:
            print(f"| {c['report_index']} | {c['report_week_label']} | {' + '.join(c['iso_weeks'])} | {c['monday']} | {c['sunday']} | {c['report_date']} | {c['report_weekday']} | {c['days_after_sunday']} | {' '.join(c['ships_in_long_table'])} |")
    elif which == 'teams':
        d = load('pva-raw-checks.json')
        print('| Code | Team-sheet title (cell) | Raw Data description(s) | Raw class (basis) | Raw category |')
        print('|---|---|---|---|---|')
        for t in d['teams']:
            ts = f"{t['team_sheet']['title']} ({t['team_sheet']['cell']})" if t['team_sheet'] else '—'
            print(f"| {t['code']} | {ts} | {'; '.join(t['raw_descriptions']) or '—'} | {'; '.join(t['raw_class']) or '—'} | {'; '.join(t['raw_category'])} |")
    elif which == 'charts':
        d = load('pva-charts.json')
        p = load('pva-chart-patterns.json')
        kinds = {c: k for k, v in p['kinds'].items() for c in v['charts']}
        cnt = defaultdict(Counter)
        for c in d['charts']:
            cnt[c['sheet']][kinds[c['chart_part']].split(' ')[0] + ('/700' if '700' in kinds[c['chart_part']] else '')] += 1
        ks = sorted({k for v in cnt.values() for k in v})
        print('| Sheet | ' + ' | '.join(ks) + ' | Total | Parts |')
        print('|---|' + '---:|' * (len(ks) + 1) + '---|')
        for sh, v in cnt.items():
            parts = [c['chart_part'].replace('chart', '').replace('.xml', '') for c in d['charts'] if c['sheet'] == sh]
            print(f"| {sh} | " + ' | '.join(str(v.get(k, '')) for k in ks) + f" | {sum(v.values())} | chart{parts[0]}–chart{parts[-1]} |")


if __name__ == '__main__':
    main(sys.argv[1])
