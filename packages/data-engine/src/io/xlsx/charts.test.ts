/**
 * Chart inventory (synthetic twin of `test/golden/pva-charts.golden.test.ts`): a hand-built workbook with a team
 * sheet and a dashboard sheet, drawings with two-cell and one-cell anchors, and chart parts with prefixed and
 * unprefixed namespaces, literal / referenced / missing series names and a rich-text title.
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { openWorkbook, parseChartXml, parseDrawingXml, stripPrefixes } from './index';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const lineChart = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
<c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>612 - General Services &#8211; Planned</a:t></a:r><a:r><a:t> vs Actual</a:t></a:r></a:p></c:rich></c:tx></c:title>
<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>
<c:lineChart><c:grouping val="standard"/><c:varyColors val="1"/>
<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Planned (earned hrs)</c:v></c:tx><c:spPr/><c:marker><c:symbol val="circle"/></c:marker>
<c:dLbls><c:dLbl><c:idx val="2"/><c:tx><c:rich><a:p><a:r><a:t>label</a:t></a:r></a:p></c:rich></c:tx></c:dLbl></c:dLbls>
<c:cat><c:strRef><c:f>'610'!$D$6:$BA$6</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Week 1</c:v></c:pt></c:strCache></c:strRef></c:cat>
<c:val><c:numRef><c:f>'610'!$D$17:$BA$17</c:f><c:numCache><c:ptCount val="1"/><c:pt idx="0"><c:v>42</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
<c:ser><c:idx val="1"/><c:order val="1"/><c:tx><c:strRef><c:f>'610'!$C$18</c:f></c:strRef></c:tx>
<c:cat><c:strRef><c:f>'610'!$D$6:$BA$6</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>'610'!$D$18:$BA$18</c:f></c:numRef></c:val></c:ser>
<c:axId val="1"/><c:axId val="2"/></c:lineChart>
<c:catAx><c:axId val="1"/><c:title><c:tx><c:rich><a:p><a:r><a:t>Axis title is not the chart title</a:t></a:r></a:p></c:rich></c:tx></c:title></c:catAx>
</c:plotArea></c:chart></c:chartSpace>`;

// Unprefixed chart namespace, a bar + line combo, one series without a name and a literal category.
const comboChart = `<chartSpace xmlns="http://schemas.openxmlformats.org/drawingml/2006/chart"><chart><plotArea>
<barChart><barDir val="col"/><grouping val="stacked"/><ser><idx val="0"/><cat><strLit><ptCount val="1"/></strLit></cat><val><numRef><f>'610 Project Cumulative Data'!$B$3:$BA$3</f></numRef></val></ser></barChart>
<lineChart><grouping val="standard"/><ser><idx val="1"/><tx><v>Actual</v></tx><val><numRef><f>'610 Project Cumulative Data'!$B$4:$BA$4</f></numRef></val></ser></lineChart>
</plotArea></chart></chartSpace>`;

const drawing = (anchors: string): string =>
  `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${REL}">${anchors}</xdr:wsDr>`;
const frame = (rid: string, name: string): string =>
  `<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="${name}"/></xdr:nvGraphicFramePr><a:graphic><a:graphicData><c:chart r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame>`;
const pos = (tag: string, col: number, row: number): string => `<xdr:${tag}><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`;

function workbook(): Uint8Array {
  const rels = (items: [string, string, string][]): string =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const sheet = (rows: string): string => `<worksheet ${NS}><sheetData>${rows}</sheetData><drawing r:id="rId1"/></worksheet>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    '_rels/.rels': strToU8(rels([['rId1', 'officeDocument', 'xl/workbook.xml']])),
    'xl/workbook.xml': strToU8(`<workbook ${NS}><sheets><sheet name="610" sheetId="1" r:id="rId1"/><sheet name="TEMP Dashboard" sheetId="2" r:id="rId2"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml']])),
    'xl/worksheets/sheet1.xml': strToU8(sheet('')),
    'xl/worksheets/sheet2.xml': strToU8(sheet('<row r="3"><c r="A3" t="inlineStr"><is><t>610</t></is></c></row><row r="29"><c r="A29" t="inlineStr"><is><t>620</t></is></c></row>')),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(rels([['rId1', 'drawing', '../drawings/drawing1.xml']])),
    'xl/worksheets/_rels/sheet2.xml.rels': strToU8(rels([['rId1', 'drawing', '../drawings/drawing2.xml']])),
    'xl/drawings/drawing1.xml': strToU8(drawing(`<xdr:oneCellAnchor>${pos('from', 55, 42)}<xdr:ext cx="6840000" cy="2448000"/>${frame('rId1', 'Chart 1')}<xdr:clientData/></xdr:oneCellAnchor><xdr:twoCellAnchor>${pos('from', 67, 11)}${pos('to', 80, 25)}${frame('rId2', 'Chart 2')}<xdr:clientData/></xdr:twoCellAnchor>`)),
    'xl/drawings/_rels/drawing1.xml.rels': strToU8(rels([['rId1', 'chart', '../charts/chart1.xml'], ['rId2', 'chart', '../charts/chart2.xml']])),
    'xl/drawings/drawing2.xml': strToU8(drawing(`<xdr:twoCellAnchor>${pos('from', 2, 30)}${pos('to', 12, 40)}${frame('rId1', 'Chart 3')}<xdr:clientData/></xdr:twoCellAnchor>`)),
    'xl/drawings/_rels/drawing2.xml.rels': strToU8(rels([['rId1', 'chart', '../charts/chart3.xml']])),
    'xl/charts/chart1.xml': strToU8(lineChart),
    'xl/charts/chart2.xml': strToU8(comboChart),
    'xl/charts/chart3.xml': strToU8(lineChart),
  });
}

describe('chart inventory', () => {
  it('strips namespace prefixes from element names only', () => {
    expect(stripPrefixes('<c:ser r:id="x"><a:t>1</a:t></c:ser>')).toBe('<ser r:id="x"><t>1</t></ser>');
  });

  it('parses a chart part: rich title, groups, literal / referenced names, references (no caches)', () => {
    expect(parseChartXml(lineChart)).toEqual({
      title: '612 - General Services – Planned vs Actual',
      groups: [
        {
          type: 'lineChart',
          grouping: 'standard',
          series: [
            { name: 'Planned (earned hrs)', cat: "'610'!$D$6:$BA$6", val: "'610'!$D$17:$BA$17" },
            { name: "='610'!$C$18", cat: "'610'!$D$6:$BA$6", val: "'610'!$D$18:$BA$18" },
          ],
        },
      ],
    });
    expect(parseChartXml(comboChart)).toEqual({
      title: null,
      groups: [
        { type: 'barChart', grouping: 'stacked', series: [{ name: null, cat: '(literal)', val: "'610 Project Cumulative Data'!$B$3:$BA$3" }] },
        { type: 'lineChart', grouping: 'standard', series: [{ name: 'Actual', cat: null, val: "'610 Project Cumulative Data'!$B$4:$BA$4" }] },
      ],
    });
  });

  it('reads drawing anchors (one-cell → top-left cell, two-cell → range) and frame names', () => {
    const xml = drawing(`<xdr:oneCellAnchor>${pos('from', 55, 42)}${frame('rId7', 'Chart 1')}</xdr:oneCellAnchor><xdr:twoCellAnchor>${pos('from', 67, 11)}${pos('to', 80, 25)}${frame('rId8', 'Chart 2')}</xdr:twoCellAnchor>`);
    expect(parseDrawingXml(xml)).toEqual([
      { anchorType: 'twoCellAnchor', anchor: 'BP12:CC26', fromRow: 12, frameName: 'Chart 2', rid: 'rId8' },
      { anchorType: 'oneCellAnchor', anchor: 'BD43', fromRow: 43, frameName: 'Chart 1', rid: 'rId7' },
    ]);
  });

  it('inventories every chart of a workbook through sheet → drawing → chart relationships', () => {
    const charts = openWorkbook(workbook()).charts!();
    expect(charts.map((c) => [c.part, c.sheet, c.anchorType, c.anchor, c.frameName, c.fromRow])).toEqual([
      ['chart2.xml', '610', 'twoCellAnchor', 'BP12:CC26', 'Chart 2', 12],
      ['chart1.xml', '610', 'oneCellAnchor', 'BD43', 'Chart 1', 43],
      ['chart3.xml', 'TEMP Dashboard', 'twoCellAnchor', 'C31:M41', 'Chart 3', 31],
    ]);
    expect(charts[1]!.groups[0]!.series).toHaveLength(2);
  });
});
