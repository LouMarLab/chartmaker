"""Inventory every chart part in the PvA workbook (xl/charts/chart*.xml):
sheet + anchor (via workbook -> sheet rels -> drawing -> drawing rels),
chart groups, series refs, axes, number formats, colours, titles, legend,
data labels.  Series caches (numCache/strCache) are NOT exported.
Writes docs/research/golden/pva-chart-inventory.csv (one row per chart) and
docs/research/golden/pva-charts.json (full detail)."""
import sys, os, re, json, csv, zipfile, posixpath
import xml.etree.ElementTree as ET
from collections import Counter, OrderedDict, defaultdict
sys.path.insert(0, os.path.dirname(__file__))
import common

NS = {'c': 'http://schemas.openxmlformats.org/drawingml/2006/chart',
      'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'xdr': 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
      'm': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'pr': 'http://schemas.openxmlformats.org/package/2006/relationships'}
RID = '{%s}id' % NS['r']
OUT_CSV = os.path.join('docs', 'research', 'golden', 'pva-chart-inventory.csv')
OUT_JSON = os.path.join('docs', 'research', 'golden', 'pva-charts.json')
EMU_PX = 9525


def rels(z, path):
    d, f = posixpath.split(path)
    rp = posixpath.join(d, '_rels', f + '.rels')
    if rp not in z.namelist():
        return {}
    root = ET.fromstring(z.read(rp))
    out = {}
    for r in root.findall('pr:Relationship', NS):
        out[r.get('Id')] = (posixpath.normpath(posixpath.join(d, r.get('Target'))), r.get('Type').rsplit('/', 1)[-1])
    return out


def val(el, path, attr='val'):
    x = el.find(path, NS) if el is not None else None
    return x.get(attr) if x is not None else None


def color_of(el):
    """Describe a fill/line colour element tree: srgbClr/schemeClr with mods."""
    if el is None:
        return None
    if el.find('a:noFill', NS) is not None and len(el) == 1:
        return 'noFill'
    sf = el.find('a:solidFill', NS) if el.tag != '{%s}solidFill' % NS['a'] else el
    if sf is None:
        if el.find('a:gradFill', NS) is not None:
            return 'gradFill'
        if el.find('a:pattFill', NS) is not None:
            return 'pattFill'
        if el.find('a:noFill', NS) is not None:
            return 'noFill'
        return None
    for tag in ('srgbClr', 'schemeClr', 'sysClr', 'prstClr'):
        c = sf.find('a:' + tag, NS)
        if c is not None:
            v = c.get('val') or c.get('lastClr')
            mods = ''.join(f"/{m.tag.split('}')[1]}={m.get('val')}" for m in c)
            return ('#' + v if tag == 'srgbClr' else f'{tag}:{v}') + mods
    return None


def sppr(el):
    if el is None:
        return {}
    sp = el.find('c:spPr', NS)
    if sp is None:
        return {}
    d = {}
    fill = color_of(sp)
    if fill:
        d['fill'] = fill
    ln = sp.find('a:ln', NS)
    if ln is not None:
        lc = color_of(ln)
        if lc:
            d['line'] = lc
        if ln.get('w'):
            d['line_w_pt'] = round(int(ln.get('w')) / 12700, 2)
        dash = ln.find('a:prstDash', NS)
        if dash is not None:
            d['dash'] = dash.get('val')
        if ln.find('a:noFill', NS) is not None:
            d['line'] = 'noFill'
    return d


def rich_text(el):
    if el is None:
        return None
    tx = el.find('c:tx', NS)
    if tx is None:
        return None
    f = tx.find('.//c:f', NS)
    if f is not None:
        return '=' + f.text
    v = tx.find('c:v', NS)
    if v is not None:
        return v.text
    ts = [t.text or '' for t in tx.iter('{%s}t' % NS['a'])]
    return ''.join(ts) if ts else None


def font_size(el):
    if el is None:
        return None
    for tag in ('defRPr', 'rPr'):
        for x in el.iter('{%s}%s' % (NS['a'], tag)):
            if x.get('sz'):
                return int(x.get('sz')) / 100
    return None


def dlbls(el):
    d = el.find('c:dLbls', NS) if el is not None else None
    if d is None:
        return None
    flags = {k: val(d, 'c:' + k) for k in ('showVal', 'showSerName', 'showCatName', 'showPercent', 'showLegendKey')}
    on = [k for k, v in flags.items() if v == '1']
    out = {'show': on}
    if val(d, 'c:dLblPos'):
        out['pos'] = val(d, 'c:dLblPos')
    nf = d.find('c:numFmt', NS)
    if nf is not None:
        out['numFmt'] = nf.get('formatCode')
    if d.findall('c:dLbl', NS):
        out['per_point'] = len(d.findall('c:dLbl', NS))
    if font_size(d.find('c:txPr', NS)):
        out['font_pt'] = font_size(d.find('c:txPr', NS))
    return out


def ref_of(ser, tag):
    e = ser.find('c:' + tag, NS)
    if e is None:
        return None
    f = e.find('.//c:f', NS)
    if f is not None:
        return f.text
    if e.find('.//c:numLit', NS) is not None or e.find('.//c:strLit', NS) is not None:
        return '(literal)'
    return None


def parse_chart(xml):
    root = ET.fromstring(xml)
    ch = root.find('c:chart', NS)
    pa = ch.find('c:plotArea', NS)
    out = OrderedDict()
    out['title'] = rich_text(ch.find('c:title', NS))
    out['title_font_pt'] = font_size(ch.find('c:title', NS))
    out['autoTitleDeleted'] = val(ch, 'c:autoTitleDeleted')
    out['style'] = val(root, 'c:style')
    out['roundedCorners'] = val(root, 'c:roundedCorners')
    out['chart_area'] = sppr(root)
    out['plot_area'] = sppr(pa)
    out['dispBlanksAs'] = val(ch, 'c:dispBlanksAs')
    out['plotVisOnly'] = val(ch, 'c:plotVisOnly')
    lg = ch.find('c:legend', NS)
    out['legend'] = None if lg is None else {
        'pos': val(lg, 'c:legendPos'), 'overlay': val(lg, 'c:overlay'),
        'deleted_entries': [val(e, 'c:idx') for e in lg.findall('c:legendEntry', NS) if val(e, 'c:delete') == '1'],
        'font_pt': font_size(lg.find('c:txPr', NS))}
    groups = []
    axes = OrderedDict()
    for ax in pa:
        t = ax.tag.split('}')[1]
        if t in ('catAx', 'valAx', 'dateAx', 'serAx'):
            aid = val(ax, 'c:axId')
            nf = ax.find('c:numFmt', NS)
            sc = ax.find('c:scaling', NS)
            txpr = ax.find('c:txPr', NS)
            rot = None
            if txpr is not None and txpr.find('a:bodyPr', NS) is not None:
                rot = txpr.find('a:bodyPr', NS).get('rot')
            axes[aid] = OrderedDict([
                ('type', t), ('pos', val(ax, 'c:axPos')), ('deleted', val(ax, 'c:delete')),
                ('numFmt', nf.get('formatCode') if nf is not None else None),
                ('sourceLinked', nf.get('sourceLinked') if nf is not None else None),
                ('min', val(sc, 'c:min')), ('max', val(sc, 'c:max')), ('orientation', val(sc, 'c:orientation')),
                ('logBase', val(sc, 'c:logBase')),
                ('majorUnit', val(ax, 'c:majorUnit')), ('baseTimeUnit', val(ax, 'c:baseTimeUnit')),
                ('majorGridlines', ax.find('c:majorGridlines', NS) is not None),
                ('gridline', sppr(ax.find('c:majorGridlines', NS)).get('line') if ax.find('c:majorGridlines', NS) is not None else None),
                ('minorGridlines', ax.find('c:minorGridlines', NS) is not None),
                ('title', rich_text(ax.find('c:title', NS))),
                ('crossAx', val(ax, 'c:crossAx')), ('crosses', val(ax, 'c:crosses')),
                ('crossesAt', val(ax, 'c:crossesAt')), ('crossBetween', val(ax, 'c:crossBetween')),
                ('tickLblPos', val(ax, 'c:tickLblPos')), ('tickLblSkip', val(ax, 'c:tickLblSkip')),
                ('majorTickMark', val(ax, 'c:majorTickMark')), ('label_rot', rot),
                ('font_pt', font_size(txpr)), ('line', sppr(ax).get('line'))])
    for g in pa:
        t = g.tag.split('}')[1]
        if not t.endswith('Chart'):
            continue
        gd = OrderedDict([('type', t), ('barDir', val(g, 'c:barDir')), ('grouping', val(g, 'c:grouping')),
                          ('varyColors', val(g, 'c:varyColors')), ('gapWidth', val(g, 'c:gapWidth')),
                          ('overlap', val(g, 'c:overlap')), ('marker', val(g, 'c:marker')),
                          ('scatterStyle', val(g, 'c:scatterStyle')),
                          ('axIds', [a.get('val') for a in g.findall('c:axId', NS)]),
                          ('dLbls', dlbls(g))])
        udb = g.find('c:upDownBars', NS)
        if udb is not None:
            gd['upDownBars'] = {'gapWidth': val(udb, 'c:gapWidth'),
                                'up': sppr(udb.find('c:upBars', NS)), 'down': sppr(udb.find('c:downBars', NS))}
        for k in ('hiLowLines', 'dropLines', 'serLines'):
            if g.find('c:' + k, NS) is not None:
                gd[k] = sppr(g.find('c:' + k, NS)) or True
        sers = []
        for s in g.findall('c:ser', NS):
            sd = OrderedDict([('idx', val(s, 'c:idx')), ('order', val(s, 'c:order')),
                              ('name', rich_text(s)), ('cat', ref_of(s, 'cat') or ref_of(s, 'xVal')),
                              ('val', ref_of(s, 'val') or ref_of(s, 'yVal')),
                              ('style', sppr(s)), ('smooth', val(s, 'c:smooth')),
                              ('invertIfNegative', val(s, 'c:invertIfNegative')),
                              ('marker', None), ('dLbls', dlbls(s)),
                              ('dPt_overrides', len(s.findall('c:dPt', NS))),
                              ('trendline', [val(tl, 'c:trendlineType') for tl in s.findall('c:trendline', NS)] or None)])
            mk = s.find('c:marker', NS)
            if mk is not None:
                sd['marker'] = {'symbol': val(mk, 'c:symbol'), 'size': val(mk, 'c:size'), **{('fill' if k == 'fill' else k): v for k, v in sppr(mk).items()}}
            sers.append(sd)
        gd['series'] = sers
        groups.append(gd)
    # primary/secondary axis designation: first group's axes are primary
    prim = set(groups[0]['axIds']) if groups else set()
    for g in groups:
        g['axis_group'] = 'primary' if set(g['axIds']) == prim else 'secondary'
    out['groups'] = groups
    out['axes'] = axes
    return out


def col_px(width_chars):
    return int(((256 * width_chars + int(128 / 7)) / 256) * 7)


class SheetGeom:
    def __init__(self, z, path):
        root = ET.fromstring(z.read(path))
        fmt = root.find('m:sheetFormatPr', NS)
        self.def_col = float(fmt.get('defaultColWidth') or (float(fmt.get('baseColWidth') or 8) + 0.71)) if fmt is not None else 8.43
        self.def_row = float(fmt.get('defaultRowHeight') or 15) if fmt is not None else 15
        self.cols = {}
        cols = root.find('m:cols', NS)
        if cols is not None:
            for c in cols.findall('m:col', NS):
                for i in range(int(c.get('min')), int(c.get('max')) + 1):
                    self.cols[i] = 0 if c.get('hidden') == '1' else float(c.get('width'))
        self.rows = {}
        sd = root.find('m:sheetData', NS)
        for r in sd.findall('m:row', NS):
            if r.get('ht'):
                self.rows[int(r.get('r'))] = 0 if r.get('hidden') == '1' else float(r.get('ht'))

    def colw_emu(self, c1):  # 1-based
        return col_px(self.cols.get(c1, self.def_col)) * EMU_PX

    def rowh_emu(self, r1):
        return int(self.rows.get(r1, self.def_row) * 12700)

    def to_cell(self, col0, coloff, row0, rowoff, cx, cy):
        c = col0 + 1; x = coloff + cx
        while x > self.colw_emu(c) and c < 16384:
            x -= self.colw_emu(c); c += 1
        r = row0 + 1; y = rowoff + cy
        while y > self.rowh_emu(r) and r < 1048576:
            y -= self.rowh_emu(r); r += 1
        return c, r


def main():
    z = zipfile.ZipFile(common.WB_PATH)
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    wbrels = rels(z, 'xl/workbook.xml')
    charts = []
    seen = set()
    for sh in wb.find('m:sheets', NS).findall('m:sheet', NS):
        name = sh.get('name'); spath = wbrels[sh.get(RID)][0]
        geom = SheetGeom(z, spath)
        for rid, (dpath, typ) in rels(z, spath).items():
            if typ != 'drawing':
                continue
            drels = rels(z, dpath)
            droot = ET.fromstring(z.read(dpath))
            for anc in droot:
                atype = anc.tag.split('}')[1]
                fr = anc.find('xdr:from', NS)
                frames = anc.findall('.//xdr:graphicFrame', NS)
                for gf in frames:
                    cref = gf.find('.//c:chart', NS)
                    if cref is None:
                        continue
                    cpath = drels[cref.get(RID)][0]
                    nm = gf.find('xdr:nvGraphicFramePr/xdr:cNvPr', NS).get('name')
                    if fr is not None:
                        c0, co, r0, ro = (int(fr.find('xdr:' + k, NS).text) for k in ('col', 'colOff', 'row', 'rowOff'))
                        if atype == 'twoCellAnchor':
                            to = anc.find('xdr:to', NS)
                            c1, r1 = int(to.find('xdr:col', NS).text) + 1, int(to.find('xdr:row', NS).text) + 1
                            ext = None; exact = True
                        else:
                            e = anc.find('xdr:ext', NS)
                            ext = (int(e.get('cx')), int(e.get('cy')))
                            c1, r1 = geom.to_cell(c0, co, r0, ro, *ext); exact = False
                        anchor = f"{common.ref(r0 + 1, c0 + 1)}:{common.ref(r1, c1)}"
                    else:
                        anchor = 'absolute'; ext = None; exact = False
                    if ext is None:
                        e = anc.find('xdr:ext', NS)
                        ext = (int(e.get('cx')), int(e.get('cy'))) if e is not None else None
                    d = parse_chart(z.read(cpath))
                    crels = rels(z, cpath)
                    rec = OrderedDict([('chart_part', cpath.split('/')[-1]), ('sheet', name), ('drawing', dpath.split('/')[-1]),
                                       ('frame_name', nm), ('anchor_type', atype), ('anchor', anchor),
                                       ('anchor_to_exact', exact),
                                       ('size_px', [round(ext[0] / EMU_PX), round(ext[1] / EMU_PX)] if ext else None),
                                       ('has_style_part', any(t == 'chartStyle' for _, t in crels.values())),
                                       ('has_colors_part', any(t == 'chartColorStyle' for _, t in crels.values()))])
                    rec.update(d)
                    charts.append(rec); seen.add(cpath)
    allparts = [n for n in z.namelist() if re.match(r'xl/charts/chart\d+\.xml$', n)]
    orphans = sorted(set(allparts) - seen)
    with open(OUT_JSON, 'w') as f:
        json.dump({'chart_parts': len(allparts), 'anchored_charts': len(charts), 'orphans': orphans, 'charts': charts},
                  f, indent=1)
    with open(OUT_CSV, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['chart_part', 'sheet', 'frame_name', 'anchor', 'anchor_exact', 'size_px', 'title', 'chart_groups',
                    'n_series', 'series(name|group|axis|cat|val|colour|line_pt|dash|marker)', 'axes(type|pos|numFmt|min|max|title|deleted)',
                    'legend', 'data_labels', 'updown_bars', 'dispBlanksAs', 'chart_area', 'plot_area'])
        for c in charts:
            grp = '; '.join(f"{g['type']}({g['grouping'] or ''}{',' + g['barDir'] if g['barDir'] else ''}{',gap=' + g['gapWidth'] if g['gapWidth'] else ''}{',ovl=' + g['overlap'] if g['overlap'] else ''},{g['axis_group']})" for g in c['groups'])
            sers = []
            for g in c['groups']:
                for s in g['series']:
                    st = s['style']
                    mk = s['marker']['symbol'] if s['marker'] else ''
                    sers.append('|'.join(str(x or '') for x in (s['name'], g['type'], g['axis_group'], s['cat'], s['val'],
                                                                 st.get('fill') or st.get('line'), st.get('line_w_pt'), st.get('dash'), mk)))
            axs = '; '.join('|'.join(str(x or '') for x in (a['type'], a['pos'], a['numFmt'], a['min'], a['max'], a['title'], a['deleted'])) for a in c['axes'].values())
            dl = [g['dLbls']['show'] for g in c['groups'] if g['dLbls'] and g['dLbls']['show']] + \
                 [s['dLbls'] for g in c['groups'] for s in g['series'] if s['dLbls'] and s['dLbls']['show']]
            udb = [g['upDownBars'] for g in c['groups'] if g.get('upDownBars')]
            w.writerow([c['chart_part'], c['sheet'], c['frame_name'], c['anchor'], c['anchor_to_exact'], c['size_px'], c['title'], grp,
                        sum(len(g['series']) for g in c['groups']), ' ;; '.join(sers), axs,
                        (c['legend'] or {}).get('pos') if c['legend'] else 'none', json.dumps(dl) if dl else '',
                        json.dumps(udb) if udb else '', c['dispBlanksAs'], json.dumps(c['chart_area']), json.dumps(c['plot_area'])])
    print('chart parts', len(allparts), 'anchored', len(charts), 'orphans', orphans)
    print(Counter(c['sheet'] for c in charts))


if __name__ == '__main__':
    main()
