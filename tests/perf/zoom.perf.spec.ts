/**
 * SPEC §5: "a line chart with 50k points pans and zooms smoothly (Canvas renderer, LTTB downsampling)".
 *
 * Harness `perf.html?mode=zoom`: 50,000 points, Canvas renderer, every zoom/pan event re-slices the visible range,
 * LTTB-downsamples it to 1,500 points, recompiles and redraws (the chart engine's own InteractionController drives
 * the viewport). Playwright performs real wheel and drag gestures; the page records the work per event and the
 * requestAnimationFrame intervals during the gestures. Budgets ("smooth" = 16–33 ms per frame): median frame
 * interval < 33 ms (≥ 30 fps) and median work per event < 33 ms; the 60 Hz target (16.7 ms) is reported alongside.
 */
import { expect, test } from '../../apps/web/e2e/support/pw';
import { HARNESS_URL } from '../../apps/web/e2e/support/servers';
import { stats, writeResult, type PerfResult } from './support';

interface ZoomStats {
  work: number[];
  frames: number[];
  drawnPoints: number;
  canvas: boolean;
}

test('50k-point line chart on Canvas with LTTB: zoom and pan frame times', async ({ page }) => {
  await page.goto(`${HARNESS_URL}/perf.html?mode=zoom&points=50000`);
  await page.waitForFunction(
    () => (window as unknown as { __perf?: { ready: boolean } }).__perf?.ready === true,
  );
  const call = <T>(fn: string, arg?: unknown): Promise<T> =>
    page.evaluate(
      ([f, a]) =>
        (window as unknown as { __perf: Record<string, (x?: unknown) => T> }).__perf[f as string]!(
          a,
        ),
      [fn, arg] as const,
    );
  const canvas = page.locator('#perf canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Warm-up gesture, then measured gestures.
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120);
  await page.mouse.dblclick(cx, cy).catch(() => undefined);
  await call('reset');
  await call('record', true);
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, -120); // zoom in around the centre
    await page.waitForTimeout(20);
  }
  await page.mouse.down();
  await page.mouse.move(cx - 300, cy, { steps: 40 }); // pan
  await page.mouse.move(cx + 200, cy, { steps: 40 });
  await page.mouse.up();
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 120); // zoom back out
    await page.waitForTimeout(20);
  }
  await call('record', false);
  const s = await call<ZoomStats>('stats');
  expect(s.canvas, 'Canvas renderer').toBe(true);
  expect(s.work.length, 'zoom/pan events handled').toBeGreaterThan(40);
  expect(s.drawnPoints).toBeLessThanOrEqual(1500);
  const work = stats(s.work);
  const frames = stats(s.frames);
  const results: PerfResult[] = [
    {
      name: 'Zoom/pan 50k-point line (Canvas, LTTB → 1,500): work per event',
      budget: 33,
      unit: 'ms',
      ...work,
      pass: work.median < 33,
      note: `60 Hz target 16.7 ms: ${work.median < 16.7 ? 'met' : 'not met'}`,
    },
    {
      name: 'Zoom/pan 50k-point line: frame interval during gestures',
      budget: 33,
      unit: 'ms',
      ...frames,
      pass: frames.median < 33,
    },
  ];
  writeResult('zoom', results);
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(results) });
  expect(work.median, `work median ${work.median} ms (p95 ${work.p95})`).toBeLessThan(33);
  expect(frames.median, `frame median ${frames.median} ms (p95 ${frames.p95})`).toBeLessThan(33);
});
