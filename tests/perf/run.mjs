#!/usr/bin/env node
/**
 * `pnpm perf` – every automated performance budget of SPEC §5 / §13.7, then one summary table.
 *
 * 1. Node: `pnpm bench` (data-engine) – parse of the three real workbooks < 3 s (skips without
 *    CHARTMAKER_SAMPLE_DATA) and filter + group + aggregate on 200k rows < 50 ms, facets < 150 ms.
 * 2. Chromium: `tests/perf/*.perf.spec.ts` via apps/web/playwright.perf.config.ts – in-browser parse through the app,
 *    filter change → re-aggregate + redraw < 150 ms on 200k rows (harness and app), 50k-point Canvas/LTTB zoom/pan.
 *
 * Exit code ≠ 0 when any step fails. Results: tests/perf/results/*.json (gitignored).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const results = join(here, 'results');
rmSync(results, { recursive: true, force: true });
mkdirSync(results, { recursive: true });

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(r.stdout ?? '');
  process.stderr.write(r.stderr ?? '');
  return { ok: r.status === 0, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}

// 1. Node benchmarks.
console.log('\n── pnpm bench (Node: parse + 200k-row query) ──');
const bench = run('pnpm', ['bench'], root);
const node = [];
const parse = /\[data-engine golden\] parse times: .* total (\d+) ms/.exec(bench.out);
if (parse)
  node.push({
    name: 'Parse in Node: the three real workbooks (pnpm bench)',
    budget: 3000,
    unit: 'ms',
    value: Number(parse[1]),
    pass: Number(parse[1]) < 3000,
  });
else
  node.push({
    name: 'Parse in Node: real workbooks (pnpm bench)',
    budget: 3000,
    unit: 'ms',
    pass: true,
    note: 'skipped: CHARTMAKER_SAMPLE_DATA not set',
  });
const q = /200k rows filter\+group\+aggregate: median ([\d.]+) ms/.exec(bench.out);
if (q)
  node.push({
    name: 'Query in Node: 200k rows filter + group + aggregate (median)',
    budget: 50,
    unit: 'ms',
    value: Number(q[1]),
    pass: Number(q[1]) < 50,
  });
const f = /facets \(3 fields\) on 200k rows: ([\d.]+) ms/.exec(bench.out);
if (f)
  node.push({
    name: 'Facets in Node: 3 fields on 200k rows',
    budget: 150,
    unit: 'ms',
    value: Number(f[1]),
    pass: Number(f[1]) < 150,
  });
writeFileSync(join(results, 'node-bench.json'), `${JSON.stringify(node, null, 2)}\n`);

// 2. Browser budgets.
console.log('\n── Playwright perf (Chromium) ──');
const pw = run(
  'pnpm',
  ['exec', 'playwright', 'test', '-c', 'playwright.perf.config.ts', '--trace', 'off'],
  join(root, 'apps', 'web'),
);

// 3. Summary.
const rows = existsSync(results)
  ? readdirSync(results)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .flatMap((f) => JSON.parse(readFileSync(join(results, f), 'utf8')))
  : [];
const fmt = (r) =>
  r.value !== undefined
    ? `${r.value}`
    : r.median !== undefined
      ? `${r.median} (p95 ${r.p95})`
      : '–';
console.log('\n── Performance budgets (SPEC §5) ──');
for (const r of rows) {
  const mark =
    r.note === 'breakdown' || r.note?.startsWith('not part') ? '    ' : r.pass ? 'PASS' : 'FAIL';
  console.log(
    `${mark}  ${r.name.padEnd(100)} ${fmt(r).padStart(18)} ms  (budget < ${r.budget} ms)${r.note && !r.note.startsWith('breakdown') ? `  ${r.note}` : ''}`,
  );
}
const failed = !bench.ok || !pw.ok || rows.some((r) => !r.pass);
console.log(failed ? '\nperf: FAILED' : '\nperf: all budgets met');
process.exit(failed ? 1 : 0);
