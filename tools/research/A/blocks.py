"""Locate and parse the sub-team blocks on PvA team sheets 610..700 by pattern.

A block header row is any row whose column-D cell is the text 'Week 1'
(column B = title, column C = 'Weekly ...').  The week columns are the
contiguous run of 'Week N' labels starting at D.  Rows below the header are
read until the first row with nothing in columns B and C.
"""
import re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import common

WEEK_RE = re.compile(r'^Week\s+(\d+)$')


def find_blocks(sheet, cells):
    rows = sorted({r for (r, c) in cells})
    out = []
    for r in rows:
        if cells.get((r, 4)) == 'Week 1':
            c = 4
            labels = []
            while isinstance(cells.get((r, c)), str) and WEEK_RE.match(cells[(r, c)].strip()):
                labels.append(cells[(r, c)])
                c += 1
            ncols = len(labels)
            title = cells.get((r, 2))
            kind = cells.get((r, 3))
            body = []
            rr = r + 1
            while cells.get((rr, 2)) is not None or cells.get((rr, 3)) is not None:
                vals = [cells.get((rr, 4 + i)) for i in range(ncols)]
                extra = {common.ref(rr, cc): cells[(rr, cc)] for cc in range(4 + ncols, 4 + ncols + 6)
                         if (rr, cc) in cells}
                body.append({'row': rr, 'b': cells.get((rr, 2)), 'c': cells.get((rr, 3)),
                             'values': vals, 'beyond_header': extra})
                rr += 1
            code = None
            m = re.match(r'^\s*(\d{3})', str(title))
            if m:
                code = m.group(1)
            out.append({'sheet': sheet, 'header_row': r, 'title': title, 'kind': kind,
                        'code': code, 'all_tables': 'ALL TABLES' in str(title),
                        'labels': labels, 'ncols': ncols,
                        'first_col': 'D', 'last_col': common.ref(r, 3 + ncols)[:-len(str(r))],
                        'rows': body})
    return out


def pairs(block):
    """Yield (scode, planned_row, actual_row) for the S-code rows of a block.
    The S code sits in column B of the Planned row; the following row with
    C=='Actual' and B empty is its Actual row."""
    rows = block['rows']
    i = 0
    while i < len(rows):
        r = rows[i]
        if r['c'] == 'Planned' and isinstance(r['b'], str) and r['b'].startswith('S'):
            act = rows[i + 1] if i + 1 < len(rows) and rows[i + 1]['c'] == 'Actual' else None
            yield r['b'], r, act
            i += 2 if act else 1
        else:
            i += 1


def label_numbers(labels):
    return [int(WEEK_RE.match(l.strip()).group(1)) for l in labels]


def all_blocks(vals=None):
    vals = vals or common.values()
    res = {}
    for sh in common.TEAM_SHEETS:
        res[sh] = find_blocks(sh, vals[sh]['cells'])
    return res


if __name__ == '__main__':
    B = all_blocks()
    for sh, bl in B.items():
        print('==', sh, 'blocks:', len(bl))
        for b in bl:
            nums = label_numbers(b['labels'])
            irregular = [(i + 1, n) for i, n in enumerate(nums) if n != i + 1]
            print(f"  {b['header_row']:>4} {str(b['title'])[:40]:40} {str(b['kind'])[:30]:30} cols D..{b['last_col']} n={b['ncols']} "
                  f"rows={len(b['rows'])} rowlabels={[ (r['b'], r['c']) for r in b['rows']][:0]} first_irregular={irregular[:1]}")
