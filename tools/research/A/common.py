"""Shared helpers for research A (PvA workbook). Read-only.

Run scripts from the repo root:  python3 -I tools/research/A/<script>.py
Workbook is read from sample-data/ by relative path. A pickle cache of the
cell grids is kept OUTSIDE the repo (env RESEARCH_CACHE or /tmp) so that
no raw data ever lands in the repository.
"""
import os, pickle, sys
import openpyxl
from openpyxl.utils import get_column_letter, column_index_from_string

WB_PATH = os.path.join('sample-data', 'Planned_vs_Actual_PSR-Hours_fixed.xlsx')
CACHE_DIR = os.environ.get('RESEARCH_CACHE', '/tmp/chartmaker-research-A-cache')
TEAM_SHEETS = ['610', '620', '630', '640', '650', '660', '670', '680', '690', '700']
REVIEW_SHEETS = TEAM_SHEETS[:-1]


def _load(data_only):
    os.makedirs(CACHE_DIR, exist_ok=True)
    tag = 'values' if data_only else 'formulas'
    p = os.path.join(CACHE_DIR, f'pva_{tag}.pkl')
    if os.path.exists(p) and os.path.getmtime(p) > os.path.getmtime(WB_PATH):
        with open(p, 'rb') as f:
            return pickle.load(f)
    wb = openpyxl.load_workbook(WB_PATH, data_only=data_only)
    out = {}
    for ws in wb.worksheets:
        cells = {}
        for row in ws.iter_rows():
            for c in row:
                if c.value is not None:
                    cells[(c.row, c.column)] = c.value
        out[ws.title] = {'cells': cells, 'max_row': ws.max_row, 'max_col': ws.max_column,
                         'state': ws.sheet_state, 'dims': ws.dimensions}
    with open(p, 'wb') as f:
        pickle.dump(out, f)
    return out


def values():
    return _load(True)


def formulas():
    return _load(False)


def ref(r, c):
    return f'{get_column_letter(c)}{r}'


def col(letter):
    return column_index_from_string(letter)


ERRORS = {'#N/A', '#VALUE!', '#REF!', '#DIV/0!', '#NAME?', '#NUM!', '#NULL!'}


def kind(v):
    """Classify a cell value: blank, zero, neg, pos, na, value_err, other_err, text."""
    if v is None:
        return 'blank'
    if isinstance(v, bool):
        return 'text'
    if isinstance(v, (int, float)):
        return 'zero' if v == 0 else ('neg' if v < 0 else 'pos')
    if isinstance(v, str):
        s = v.strip()
        if s == '#N/A':
            return 'na'
        if s == '#VALUE!':
            return 'value_err'
        if s in ERRORS:
            return 'other_err'
        if s == '':
            return 'emptystr'
        return 'text'
    return 'other:' + type(v).__name__
