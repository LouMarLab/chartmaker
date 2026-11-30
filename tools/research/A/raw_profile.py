"""Profile every column of 'Raw Data (Parsed)' (types, distinct counts, small
value sets) and print the side table (report calendar).  Prints aggregates only."""
import sys, os, json, datetime
from collections import Counter, defaultdict
sys.path.insert(0, os.path.dirname(__file__))
import common

SHEET = 'Raw Data (Parsed)'


def load_rows(vals=None):
    vals = vals or common.values()
    s = vals[SHEET]['cells']
    hdr = {c: s[(1, c)] for c in range(1, 27)}
    rows = []
    for r in range(2, vals[SHEET]['max_row'] + 1):
        if (r, 1) not in s and (r, 4) not in s:
            continue
        d = {hdr[c]: s.get((r, c)) for c in range(1, 27)}
        d['_row'] = r
        rows.append(d)
    side = []
    for r in range(2, 200):
        if (r, 30) in s:
            side.append({'row': r, 'week': s.get((r, 30)), 'report_week': s.get((r, 31)),
                         'report_date': s.get((r, 32)), 'ships_own_page': s.get((r, 33)),
                         'code_rows': s.get((r, 34)), 'recovered_rows': s.get((r, 35))})
    return hdr, rows, side


def tname(x):
    return type(x).__name__ if x is not None else 'blank'


if __name__ == '__main__':
    hdr, rows, side = load_rows()
    print('data rows', len(rows), 'last row', rows[-1]['_row'])
    for c in range(1, 27):
        h = hdr[c]
        vals = [r[h] for r in rows]
        types = Counter(tname(x) for x in vals)
        distinct = Counter(x for x in vals if x is not None)
        num = [x for x in vals if isinstance(x, (int, float))]
        line = f"{common.ref(1, c)[:-1]:>2} {h!r:28} types={dict(types)} distinct={len(distinct)}"
        if num:
            line += f" min={min(num)} max={max(num)} neg={sum(1 for x in num if x < 0)} zero={sum(1 for x in num if x == 0)} nonint={sum(1 for x in num if float(x) != int(x))}"
        print(line)
        if len(distinct) <= 30 and h not in ('Overall Actual',):
            print('     values:', sorted(distinct.items(), key=lambda kv: str(kv[0]))[:30])
    print('\nSIDE TABLE (AD:AI)')
    for x in side:
        print(x)
