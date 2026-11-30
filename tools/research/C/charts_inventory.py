"""Inventory the charts in the rebalancing workbook (run from repo root)."""
import zipfile, re, xml.etree.ElementTree as ET
P = 'sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx'
z = zipfile.ZipFile(P)
ns = {'c': 'http://schemas.openxmlformats.org/drawingml/2006/chart',
      'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
      'xdr': 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'm': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'pr': 'http://schemas.openxmlformats.org/package/2006/relationships'}
wb = ET.fromstring(z.read('xl/workbook.xml'))
rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
rid2t = {r.get('Id'): r.get('Target') for r in rels}
sheet_of = {}
for s in wb.find('m:sheets', ns):
    sheet_of['xl/' + rid2t[s.get('{%s}id' % ns['r'])].lstrip('/').replace('xl/', '')] = s.get('name')
def txt(el):
    return ''.join(t.text or '' for t in el.iter('{%s}t' % ns['a'])) if el is not None else None
for sh, name in sheet_of.items():
    rp = sh.replace('worksheets/', 'worksheets/_rels/') + '.rels'
    if rp not in z.namelist(): continue
    for r in ET.fromstring(z.read(rp)):
        if not r.get('Target').endswith('.xml') or 'drawing' not in r.get('Target'): continue
        dpath = 'xl/drawings/' + r.get('Target').split('/')[-1]
        drels = {x.get('Id'): 'xl/charts/' + x.get('Target').split('/')[-1] for x in ET.fromstring(z.read(dpath.replace('drawings/', 'drawings/_rels/') + '.rels'))}
        d = ET.fromstring(z.read(dpath))
        for anchor in d:
            fr = anchor.find('xdr:from', ns); to = anchor.find('xdr:to', ns)
            gf = anchor.find('.//c:chart', ns)
            if gf is None: continue
            cpath = drels[gf.get('{%s}id' % ns['r'])]
            c = ET.fromstring(z.read(cpath))
            pos = f"col{fr.find('xdr:col', ns).text}/row{fr.find('xdr:row', ns).text} -> col{to.find('xdr:col', ns).text}/row{to.find('xdr:row', ns).text}" if fr is not None and to is not None else ''
            title = c.find('c:chart/c:title', ns)
            print(f"\n=== {cpath} on sheet '{name}' at {pos}")
            print('title:', txt(title) or (title.find('.//c:f', ns).text if title is not None and title.find('.//c:f', ns) is not None else None))
            print('autoTitleDeleted:', (c.find('c:chart/c:autoTitleDeleted', ns).get('val') if c.find('c:chart/c:autoTitleDeleted', ns) is not None else None))
            pa = c.find('c:chart/c:plotArea', ns)
            for ch in pa:
                tag = ch.tag.split('}')[1]
                if not tag.endswith('Chart'): continue
                bd = ch.find('c:barDir', ns); gp = ch.find('c:grouping', ns); ov = ch.find('c:overlap', ns); gw = ch.find('c:gapWidth', ns)
                print(f"  {tag}: barDir={bd.get('val') if bd is not None else ''} grouping={gp.get('val') if gp is not None else ''} overlap={ov.get('val') if ov is not None else ''} gapWidth={gw.get('val') if gw is not None else ''} axIds={[a.get('val') for a in ch.findall('c:axId', ns)]}")
                for s in ch.findall('c:ser', ns):
                    tx = s.find('c:tx', ns)
                    nm = (tx.find('.//c:f', ns).text if tx is not None and tx.find('.//c:f', ns) is not None else txt(tx) if tx is not None else '')
                    nmv = tx.find('.//c:v', ns).text if tx is not None and tx.find('.//c:v', ns) is not None else ''
                    cat = s.find('c:cat//c:f', ns); val = s.find('c:val//c:f', ns)
                    sp = s.find('c:spPr', ns)
                    fill = sp.find('a:solidFill/a:srgbClr', ns) if sp is not None else None
                    ln = sp.find('a:ln', ns) if sp is not None else None
                    lnc = ln.find('.//a:srgbClr', ns) if ln is not None else None
                    mk = s.find('c:marker/c:symbol', ns); sm = s.find('c:smooth', ns)
                    dash = ln.find('a:prstDash', ns) if ln is not None else None
                    print(f"    series name={nm!r} ({nmv}) cat={cat.text if cat is not None else None} val={val.text if val is not None else None} fill={fill.get('val') if fill is not None else None} line={lnc.get('val') if lnc is not None else None} lineW={ln.get('w') if ln is not None else None} dash={dash.get('val') if dash is not None else None} marker={mk.get('val') if mk is not None else None} smooth={sm.get('val') if sm is not None else None}")
            for ax in pa:
                tag = ax.tag.split('}')[1]
                if not tag.endswith('Ax'): continue
                t = ax.find('c:title', ns); nf = ax.find('c:numFmt', ns); pos_ = ax.find('c:axPos', ns); dl = ax.find('c:delete', ns)
                mg = ax.find('c:majorGridlines', ns); cr = ax.find('c:crosses', ns); mn = ax.find('c:scaling/c:min', ns); mx = ax.find('c:scaling/c:max', ns)
                print(f"  axis {tag} id={ax.find('c:axId', ns).get('val')} pos={pos_.get('val') if pos_ is not None else ''} delete={dl.get('val') if dl is not None else ''} title={txt(t)!r} numFmt={nf.get('formatCode') if nf is not None else None} gridlines={mg is not None} crosses={cr.get('val') if cr is not None else None} min={mn.get('val') if mn is not None else None} max={mx.get('val') if mx is not None else None}")
            lg = c.find('c:chart/c:legend/c:legendPos', ns)
            print('  legend:', lg.get('val') if lg is not None else None)
