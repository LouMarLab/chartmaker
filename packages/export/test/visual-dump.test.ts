// Opt-in visual check: DUMP_DIR=/some/dir pnpm vitest run --project export test/visual-dump.test.ts writes PNG/PDF/PPTX/SVG samples.
import { writeFile } from 'node:fs/promises';
import { it } from 'vitest';
import { exportSvg } from '../src/index.js';
import { b64, openHarness } from './helpers/browser.js';
import { META, fancyScene, shadedGapScene } from './fixtures.js';

const OUT = process.env.DUMP_DIR as string;

it.skipIf(!OUT)('dump', async () => {
  const h = await openHarness();
  const r = await h.run<{ png: string; pdf: string; pptx: string; pptxImg: string }>(`
    const png = await CM.exportPngBytes(CM.fixtures.shadedGapScene(), { scale: 2, meta: CM.fixtures.META });
    const pdf = await CM.exportPdf(CM.fixtures.chartReport(), CM.fixtures.META);
    const pptx = await CM.exportPptx({ meta: CM.fixtures.META, mode: 'native', slides: [{ title: 'Shaded gap', scene: CM.fixtures.shadedGapScene() }, { title: 'Columns', scene: CM.fixtures.columnScene() }, { reportPage: { report: CM.fixtures.textReport(), pageIndex: 0 } }] });
    const pptxImg = await CM.exportPptx({ meta: CM.fixtures.META, slides: [{ title: 'Shaded gap', scene: CM.fixtures.shadedGapScene() }, { reportPage: { report: CM.fixtures.chartReport(), pageIndex: 0 } }] });
    return { png: CM.toBase64(png), pdf: CM.toBase64(pdf), pptx: CM.toBase64(pptx.bytes), pptxImg: CM.toBase64(pptxImg.bytes) };
  `);
  await writeFile(`${OUT}/chart.png`, b64(r.png));
  await writeFile(`${OUT}/report.pdf`, b64(r.pdf));
  await writeFile(`${OUT}/native.pptx`, b64(r.pptx));
  await writeFile(`${OUT}/image.pptx`, b64(r.pptxImg));
  await writeFile(`${OUT}/outlined.svg`, await exportSvg(shadedGapScene(), { text: 'outline', meta: META }));
  await writeFile(`${OUT}/embedded.svg`, await exportSvg(fancyScene(), { meta: META }));
  await h.close();
}, 120_000);
