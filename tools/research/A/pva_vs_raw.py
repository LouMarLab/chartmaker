"""Join team-sheet block cells to 'Raw Data (Parsed)' Code rows and test
Planned == Period Progress, Actual == Period Actual.

Hypothesis POS: position i (column D = 1) is report index i (Raw 'Week').
Hypothesis LBL: the header label 'Week N' is report index N.
Prints match statistics and mismatch patterns (aggregates + cell refs only)."""
import sys, os, json
from collections import Counter, defaultdict
sys.path.insert(0, os.path.dirname(__file__))
import common, blocks, raw_profile


def raw_index(rows):
    idx = defaultdict(list)
    for r in rows:
        if r['Level'] == 'Code':
            idx[(r['Week'], r['Ship'], r['Code'])].append(r)
    return idx


def compare(B, idx, mode):
    stats = Counter()
    mism = []
    per_sheet = defaultdict(Counter)
    for sh, bl in B.items():
        for b in bl:
            if b['all_tables']:
                continue
            nums = blocks.label_numbers(b['labels'])
            for scode, prow, arow in blocks.pairs(b):
                for which, row, field in (('Planned', prow, 'Period Progress'), ('Actual', arow, 'Period Actual')):
                    if row is None:
                        continue
                    for i, v in enumerate(row['values']):
                        week = (i + 1) if mode == 'POS' else nums[i]
                        cands = idx.get((week, scode, b['code']), [])
                        rv = [c[field] for c in cands]
                        cell = common.ref(row['row'], 4 + i)
                        if v is None:
                            if not cands:
                                k = 'blank/absent'
                            elif all(x is None for x in rv):
                                k = 'blank/raw-blank'
                            elif all(x == 0 for x in rv):
                                k = 'blank/raw-zero'
                            else:
                                k = 'blank/raw-nonzero'
                        elif not cands:
                            k = 'value/absent'
                        elif any(x == v for x in rv):
                            k = 'match'
                        elif rv == [None] and v == 0:
                            k = 'zero/raw-blank'
                        else:
                            k = 'MISMATCH'
                            mism.append((sh, cell, b['code'], scode, which, week, v, rv))
                        stats[(which, k)] += 1
                        per_sheet[sh][(which, k)] += 1
    return stats, mism, per_sheet


if __name__ == '__main__':
    hdr, rows, side = raw_profile.load_rows()
    idx = raw_index(rows)
    B = blocks.all_blocks()
    for mode in ('POS', 'LBL'):
        stats, mism, per_sheet = compare(B, idx, mode)
        print('=====', mode)
        for k, n in sorted(stats.items()):
            print('  ', k, n)
        for sh in per_sheet:
            ps = per_sheet[sh]
            m = sum(n for (w, k), n in ps.items() if k == 'match')
            mm = sum(n for (w, k), n in ps.items() if k == 'MISMATCH')
            print(f'   sheet {sh}: match={m} mismatch={mm} other={dict((k, n) for k, n in ps.items() if k[1] not in ("match", "MISMATCH"))}')
        print('  mismatches:', len(mism))
        pat = Counter((m[0], m[4], m[5]) for m in mism)
        for k, n in sorted(pat.items())[:80]:
            print('    ', k, n)
