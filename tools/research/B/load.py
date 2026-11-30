"""Research B: shared loader for the four P6 query sheets.

Reads sample-data by relative path (run from the repo root). Dates are returned
as Excel serials (float, 1900 system, epoch 1899-12-30) so results match what a
browser parser that reads raw cell values will see. Adds `_row` (1-based sheet
row) for traceability. Never prints rows.
"""
import datetime as _dt
import os
import pickle

import openpyxl
import pandas as pd

REB = "sample-data/Rebalancing Dataset Queries.xlsx"
MAN = "sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx"
SHEETS = {
    "Query2": (REB, "Query2"),
    "Query3": (REB, "Query3"),
    "P6_Data": (MAN, "P6_Data"),
    "P6_History": (MAN, "P6_History"),
}
EPOCH = _dt.datetime(1899, 12, 30)
DATE_COLS_A = ["Planned Start", "Planned Finish", "Actual Start", "Actual Finish",
               "Remaining Start", "Remaining Finish", "Early Start", "Early Finish",
               "Late Finish", "Data Date"]
DATE_COLS_B = ["Period Start", "Period End"]
CACHE = os.environ.get("RB_CACHE")  # optional pickle cache path (outside the repo)


def to_serial(v):
    if isinstance(v, _dt.datetime):
        d = v - EPOCH
        return d.days + d.seconds / 86400.0
    if isinstance(v, _dt.date):
        return float((_dt.datetime(v.year, v.month, v.day) - EPOCH).days)
    return v


def _read(path, sheet):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[sheet]
    rows = ws.iter_rows(values_only=True)
    header = list(next(rows))
    data = []
    for i, r in enumerate(rows, start=2):
        if all(v is None for v in r):
            continue
        data.append([to_serial(v) for v in r] + [i])
    df = pd.DataFrame(data, columns=header + ["_row"])
    return header, df


def load_all():
    if CACHE and os.path.exists(CACHE):
        with open(CACHE, "rb") as f:
            return pickle.load(f)
    out = {k: _read(*v) for k, v in SHEETS.items()}
    if CACHE:
        with open(CACHE, "wb") as f:
            pickle.dump(out, f)
    return out


def serial_to_date(s):
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return None
    return EPOCH + _dt.timedelta(days=float(s))


def iso(s):
    d = serial_to_date(s)
    return None if d is None else d.strftime("%Y-%m-%d %H:%M" if (float(s) % 1) else "%Y-%m-%d")
