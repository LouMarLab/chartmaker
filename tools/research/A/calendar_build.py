"""Build the report-week calendar from the 'Raw Data (Parsed)' side table
(AD:AI) and cross-check against columns A:C of the long table.
Writes docs/research/golden/pva-calendar.json."""
import sys, os, json, datetime as dt
from collections import Counter, defaultdict, OrderedDict
sys.path.insert(0, os.path.dirname(__file__))
import common, raw_profile

OUT = os.path.join('docs', 'research', 'golden', 'pva-calendar.json')
EPOCH = dt.date(1899, 12, 30)


def iso_monday(y, w):
    return dt.date.fromisocalendar(y, w, 1)


def parse_label(lbl):
    """'2552 - 2601' -> [(2025,52),(2026,1)];  '2602' -> [(2026,2)]"""
    parts = [p.strip() for p in str(lbl).split('-')]
    return [(2000 + int(p[:2]), int(p[2:])) for p in parts]


def main():
    hdr, rows, side = raw_profile.load_rows()
    # long-table view of each report index
    lt = defaultdict(lambda: {'labels': Counter(), 'dates': Counter(), 'rows': 0, 'blank_dates': 0, 'ships': Counter()})
    for r in rows:
        x = lt[r['Week']]
        x['labels'][r['Report Week']] += 1
        x['rows'] += 1
        x['ships'][r['Ship']] += 1
        if r['Report Date'] is None:
            x['blank_dates'] += 1
        else:
            x['dates'][r['Report Date']] += 1
    cal = []
    problems = []
    for s in side:
        idx = s['week']; lbl = s['report_week']; rd = s['report_date']
        rd = rd.date() if isinstance(rd, dt.datetime) else rd
        weeks = parse_label(lbl)
        mon = iso_monday(*weeks[0]); sun = iso_monday(*weeks[-1]) + dt.timedelta(days=6)
        x = lt[idx]
        txt_dates = list(x['dates'])
        txt_ok = all(dt.datetime.strptime(t, '%m/%d/%Y').date() == rd for t in txt_dates)
        if not txt_ok:
            problems.append(('report date text differs', idx, txt_dates, str(rd)))
        if list(x['labels']) != [lbl]:
            problems.append(('report week label differs', idx, dict(x['labels']), lbl))
        cal.append(OrderedDict([
            ('report_index', idx), ('report_week_label', lbl),
            ('iso_weeks', [f'{y}-W{w:02d}' for y, w in weeks]),
            ('combined_weeks', len(weeks) > 1),
            ('monday', mon.isoformat()), ('sunday', sun.isoformat()),
            ('monday_serial', (mon - EPOCH).days), ('sunday_serial', (sun - EPOCH).days),
            ('report_date', rd.isoformat()), ('report_date_serial', (rd - EPOCH).days),
            ('report_weekday', rd.strftime('%a')), ('days_after_sunday', (rd - sun).days),
            ('ships_with_own_page', s['ships_own_page']), ('code_rows', s['code_rows']),
            ('recovered_rows', s['recovered_rows']),
            ('long_table_rows', x['rows']), ('long_table_blank_report_dates', x['blank_dates']),
            ('ships_in_long_table', sorted(x['ships'])),
            ('side_table_cells', f"'Raw Data (Parsed)'!AD{s['row']}:AI{s['row']}")]))
    # consecutive check
    idxs = [c['report_index'] for c in cal]
    gaps = [i for i in range(1, max(idxs) + 1) if i not in idxs]
    isos = [w for c in cal for w in c['iso_weeks']]
    out = OrderedDict([
        ('source', "'Raw Data (Parsed)'!AD1:AI46 (side table) + columns A:C"),
        ('generated_by', 'tools/research/A/calendar_build.py'),
        ('n_reports', len(cal)), ('first', cal[0]['iso_weeks']), ('last', cal[-1]['iso_weeks']),
        ('missing_report_indices', gaps),
        ('iso_weeks_covered', len(isos)), ('duplicate_iso_weeks', [w for w, n in Counter(isos).items() if n > 1]),
        ('report_weekday_counts', dict(Counter(c['report_weekday'] for c in cal))),
        ('days_after_sunday_counts', dict(Counter(c['days_after_sunday'] for c in cal))),
        ('blank_report_date_rows_by_index', {c['report_index']: c['long_table_blank_report_dates'] for c in cal if c['long_table_blank_report_dates']}),
        ('cross_check_problems', problems),
        ('calendar', cal)])
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1)
    for c in cal:
        print(c['report_index'], c['report_week_label'], c['iso_weeks'], c['monday'], c['sunday'], c['report_date'], c['report_weekday'], c['days_after_sunday'], c['long_table_blank_report_dates'], c['ships_in_long_table'])
    print({k: out[k] for k in ('n_reports', 'missing_report_indices', 'duplicate_iso_weeks', 'report_weekday_counts', 'days_after_sunday_counts', 'blank_report_date_rows_by_index', 'cross_check_problems')})


if __name__ == '__main__':
    main()
