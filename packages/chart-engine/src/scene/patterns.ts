/**
 * The Excel / OOXML preset patterns (`prstPattern`, research D FO-09) as 8 × 8 bitmaps. Each row is a byte, most
 * significant bit = leftmost pixel. Tiles are emitted as merged horizontal runs of rects, so SVG `<pattern>` and
 * Canvas `createPattern` draw the same pixels deterministically. Bitmaps approximate Excel's at 100 % zoom.
 *
 * @packageDocumentation
 */
import type { ExcelPatternName, SceneNode } from '@chartmaker/contracts';

const rep = (rows: number[], times: number): number[] => Array.from({ length: times }, () => rows).flat();

/** Diagonal stripes: `dir` 1 = down (\), −1 = up (/); `period` px, `width` px, optional dash (pixels on / off). */
function diag(dir: 1 | -1, period: number, width: number, dash = 0): number[] {
  const rows: number[] = [];
  for (let y = 0; y < 8; y++) {
    let b = 0;
    for (let x = 0; x < 8; x++) {
      const k = (((dir === 1 ? x - y : x + y) % period) + period) % period;
      const on = k < width && (dash === 0 || Math.floor(y / dash) % 2 === 0);
      if (on) b |= 0x80 >> x;
    }
    rows.push(b);
  }
  return rows;
}

function transpose(rows: readonly number[]): number[] {
  return Array.from({ length: 8 }, (_, y) => {
    let b = 0;
    for (let x = 0; x < 8; x++) if ((rows[x] ?? 0) & (0x80 >> y)) b |= 0x80 >> x;
    return b;
  });
}

const HORZ = {
  horz: [0xff, 0xff, 0, 0, 0, 0, 0, 0],
  ltHorz: [0xff, 0, 0, 0, 0, 0, 0, 0],
  dkHorz: [0xff, 0xff, 0, 0, 0xff, 0xff, 0, 0],
  narHorz: [0xff, 0, 0xff, 0, 0xff, 0, 0xff, 0],
  dashHorz: [0xf0, 0, 0, 0, 0x0f, 0, 0, 0],
};

/** Bitmap and pixel scale of every Excel pattern. */
export const EXCEL_PATTERNS: Record<ExcelPatternName, { rows: number[]; scale?: number }> = {
  pct5: { rows: [0x80, 0, 0, 0, 0x08, 0, 0, 0] },
  pct10: { rows: [0x80, 0, 0x08, 0, 0x80, 0, 0x08, 0] },
  pct20: { rows: [0x88, 0, 0x22, 0, 0x88, 0, 0x22, 0] },
  pct25: { rows: rep([0x88, 0x22], 4) },
  pct30: { rows: rep([0xaa, 0x44, 0xaa, 0x11], 2) },
  pct40: { rows: [0xaa, 0x55, 0xaa, 0x44, 0xaa, 0x55, 0xaa, 0x11] },
  pct50: { rows: rep([0xaa, 0x55], 4) },
  pct60: { rows: rep([0xee, 0x55, 0xbb, 0x55], 2) },
  pct70: { rows: rep([0xee, 0x55, 0xee, 0xbb], 2) },
  pct75: { rows: rep([0xee, 0xbb], 4) },
  pct80: { rows: rep([0xef, 0xbb, 0xfe, 0xbb], 2) },
  pct90: { rows: rep([0xf7, 0xff, 0xdf, 0xfd], 2) },
  ...Object.fromEntries(Object.entries(HORZ).map(([k, v]) => [k, { rows: v }])),
  vert: { rows: transpose(HORZ.horz) },
  ltVert: { rows: transpose(HORZ.ltHorz) },
  dkVert: { rows: transpose(HORZ.dkHorz) },
  narVert: { rows: transpose(HORZ.narHorz) },
  dashVert: { rows: transpose(HORZ.dashHorz) },
  cross: { rows: [0xff, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80] },
  dnDiag: { rows: diag(1, 4, 2) },
  upDiag: { rows: diag(-1, 4, 2) },
  ltDnDiag: { rows: diag(1, 4, 1) },
  ltUpDiag: { rows: diag(-1, 4, 1) },
  dkDnDiag: { rows: diag(1, 4, 3) },
  dkUpDiag: { rows: diag(-1, 4, 3) },
  wdDnDiag: { rows: diag(1, 8, 3) },
  wdUpDiag: { rows: diag(-1, 8, 3) },
  dashDnDiag: { rows: diag(1, 4, 1, 2) },
  dashUpDiag: { rows: diag(-1, 4, 1, 2) },
  diagCross: { rows: [0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81] },
  smCheck: { rows: rep([0xcc, 0xcc, 0x33, 0x33], 2) },
  lgCheck: { rows: [0xf0, 0xf0, 0xf0, 0xf0, 0x0f, 0x0f, 0x0f, 0x0f] },
  smGrid: { rows: [0xff, 0x88, 0x88, 0x88, 0xff, 0x88, 0x88, 0x88] },
  lgGrid: { rows: [0xff, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80], scale: 2 },
  dotGrid: { rows: [0xaa, 0, 0x80, 0, 0x80, 0, 0x80, 0] },
  smConfetti: { rows: [0x80, 0x10, 0x02, 0x20, 0x01, 0x08, 0x40, 0x04] },
  lgConfetti: { rows: [0xc0, 0xc0, 0x0c, 0x0c, 0x30, 0x30, 0x03, 0x03], scale: 2 },
  horzBrick: { rows: [0xff, 0x80, 0x80, 0x80, 0xff, 0x08, 0x08, 0x08] },
  diagBrick: { rows: [0x80, 0x40, 0x20, 0x10, 0x18, 0x24, 0x42, 0x81] },
  solidDmnd: { rows: [0x10, 0x38, 0x7c, 0xfe, 0x7c, 0x38, 0x10, 0x00] },
  openDmnd: { rows: [0x80, 0x41, 0x22, 0x14, 0x08, 0x14, 0x22, 0x41] },
  dotDmnd: { rows: [0x80, 0x00, 0x22, 0x00, 0x08, 0x00, 0x22, 0x00] },
  plaid: { rows: [0xaa, 0x55, 0xaa, 0x55, 0x0f, 0x0f, 0x0f, 0x0f] },
  sphere: { rows: [0x77, 0x89, 0x8f, 0x8f, 0x77, 0x98, 0xf8, 0xf8] },
  weave: { rows: [0x88, 0x54, 0x22, 0x45, 0x88, 0x14, 0x22, 0x51] },
  divot: { rows: [0x00, 0x10, 0x08, 0x10, 0x00, 0x01, 0x80, 0x01] },
  shingle: { rows: [0x03, 0x84, 0x48, 0x30, 0x0c, 0x02, 0x01, 0x01] },
  wave: { rows: [0x00, 0x18, 0xa4, 0x03, 0x00, 0x18, 0xa4, 0x03] },
  trellis: { rows: [0xff, 0x66, 0xff, 0x99, 0xff, 0x66, 0xff, 0x99] },
  zigZag: { rows: [0x81, 0x42, 0x24, 0x18, 0x81, 0x42, 0x24, 0x18] },
} as Record<ExcelPatternName, { rows: number[]; scale?: number }>;

/** True for Excel pattern names. */
export function isExcelPattern(name: string): name is ExcelPatternName {
  return Object.prototype.hasOwnProperty.call(EXCEL_PATTERNS, name);
}

/** Share of foreground pixels of a pattern (0..1). */
export function patternCoverage(name: ExcelPatternName): number {
  const rows = EXCEL_PATTERNS[name].rows;
  let n = 0;
  for (const r of rows) for (let x = 0; x < 8; x++) if (r & (0x80 >> x)) n++;
  return n / 64;
}

/** Tile marks (merged horizontal runs) of an Excel pattern; tile size = 8 × scale × `pixel`. */
export function excelPatternTile(name: ExcelPatternName, color: string, id: string, pixel = 1): { size: number; children: SceneNode[] } {
  const def = EXCEL_PATTERNS[name];
  const px = (def.scale ?? 1) * pixel;
  const children: SceneNode[] = [];
  def.rows.forEach((row, y) => {
    let x = 0;
    while (x < 8) {
      if (!(row & (0x80 >> x))) {
        x++;
        continue;
      }
      let end = x;
      while (end < 8 && row & (0x80 >> end)) end++;
      children.push({ kind: 'rect', id: `${id}-${y}-${x}`, role: 'pattern', x: x * px, y: y * px, width: (end - x) * px, height: px, fill: color });
      x = end;
    }
  });
  return { size: 8 * px, children };
}
