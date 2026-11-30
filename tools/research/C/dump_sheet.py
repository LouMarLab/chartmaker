"""Dump a sheet's cells: address, formula (if any) and cached value.
Usage: python3 -I tools/research/C/dump_sheet.py SHEET [range]   (run from repo root)"""
import sys, openpyxl
P = 'sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx'
sheet = sys.argv[1]; rng = sys.argv[2] if len(sys.argv) > 2 else None
wf = openpyxl.load_workbook(P, read_only=False)[sheet]
wv = openpyxl.load_workbook(P, data_only=True, read_only=False)[sheet]
rows = wf[rng] if rng else wf.iter_rows()
for row in rows:
    for c in row:
        if c.value is None: continue
        v = wv[c.coordinate].value
        f = c.value
        if hasattr(f, 'text'): f = '{ARRAY ' + str(f.ref) + '} ' + str(f.text)
        if isinstance(f, str) and f.startswith('=') or (isinstance(f,str) and f.startswith('{ARRAY')):
            print(f"{c.coordinate}\tF: {f}\t=> {v!r}")
        else:
            print(f"{c.coordinate}\t{v!r}")
