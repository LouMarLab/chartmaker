"""Research B: raw OOXML cell-type census for the P6 query sheets.

Reads the worksheet XML directly (no openpyxl coercion) and counts, per column,
the cell type attribute (t="s" shared string, t="str", t="inlineStr", t="b",
t="e" error, absent = number) and the style's number format. Prints counts only,
never cell values. Run from the repo root:

    python3 -I tools/research/B/xml_cell_types.py
"""
import collections
import json
import re
import sys
import zipfile

FILES = {
    "Query2": ("sample-data/Rebalancing Dataset Queries.xlsx", "Query2"),
    "Query3": ("sample-data/Rebalancing Dataset Queries.xlsx", "Query3"),
    "P6_Data": ("sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx", "P6_Data"),
    "P6_History": ("sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx", "P6_History"),
}

CELL_RE = re.compile(rb'<c r="([A-Z]+)(\d+)"([^>]*?)(/>|>(.*?)</c>)', re.S)
ATTR_T = re.compile(rb'\bt="([^"]+)"')
ATTR_S = re.compile(rb'\bs="(\d+)"')


def sheet_path(z, name):
    wb = z.read("xl/workbook.xml").decode()
    rels = z.read("xl/_rels/workbook.xml.rels").decode()
    rid = re.search(r'<sheet name="%s" [^>]*r:id="(rId\d+)"' % re.escape(name), wb).group(1)
    target = re.search(r'Id="%s"[^>]*Target="([^"]+)"' % rid, rels)
    if not target:
        target = re.search(r'Target="([^"]+)"[^>]*Id="%s"' % rid, rels)
    t = target.group(1)
    return t if t.startswith("xl/") else "xl/" + t.lstrip("/")


def numfmts(z):
    st = z.read("xl/styles.xml").decode()
    custom = {int(a): b for a, b in re.findall(r'<numFmt numFmtId="(\d+)" formatCode="([^"]*)"', st)}
    xfs = re.search(r"<cellXfs[^>]*>(.*?)</cellXfs>", st, re.S).group(1)
    ids = [int(x) for x in re.findall(r'<xf [^>]*numFmtId="(\d+)"', xfs)]
    builtin = {0: "General", 14: "m/d/yyyy", 22: "m/d/yy h:mm"}
    return [custom.get(i, builtin.get(i, "builtin#%d" % i)) for i in ids]


def census():
    out = {}
    for key, (path, sheet) in FILES.items():
        z = zipfile.ZipFile(path)
        fmts = numfmts(z)
        data = z.read(sheet_path(z, sheet))
        census = collections.defaultdict(collections.Counter)
        header = {}
        for m in CELL_RE.finditer(data):
            col, row, attrs = m.group(1).decode(), int(m.group(2)), m.group(3)
            t = ATTR_T.search(attrs)
            s = ATTR_S.search(attrs)
            body = m.group(5) or b""
            has_v = b"<v>" in body or b"<is>" in body
            ttype = t.group(1).decode() if t else "n"
            if row == 1:
                header[col] = ttype
                continue
            fmt = fmts[int(s.group(1))] if s else "General"
            census[col][(ttype if has_v else "empty", fmt)] += 1
        out[key] = {
            "headerTypes": header,
            "columns": {c: {"%s|%s" % k: v for k, v in cnt.items()} for c, cnt in sorted(census.items(), key=lambda kv: (len(kv[0]), kv[0]))},
        }
    return out


def main():
    json.dump(census(), sys.stdout, indent=1)


if __name__ == "__main__":
    main()
