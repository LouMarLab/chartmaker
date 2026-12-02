#!/usr/bin/env node
/**
 * Build-output check (review n6, VERIFICATION R-13.11.3 / R-5.12): after `vite build`, asserts that no chunk of
 * `apps/web/dist` carries the crypto polyfills that ExcelJS's prebuilt browser bundle used to bring along, that the
 * Excel chunk has no core-js / regenerator-runtime either, and that the Excel writer is
 * still bundled (lazy chunk, built from ExcelJS's sources). Run by `pnpm --filter @chartmaker/web build`.
 *
 * Usage: node scripts/check-bundle.mjs [distDir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(process.argv[2] ?? join(fileURLToPath(new URL('..', import.meta.url)), 'dist'));

/** Markers of browserify's node polyfills (crypto-browserify and friends, core-js, regenerator-runtime). */
const FORBIDDEN = [
  ['elliptic', /elliptic|secp256k1|EllipticCurve/],
  ['bn.js', /BN\.prototype\._init|bn\.js/],
  ['asn1.js / browserify-sign', /asn1\.js|browserify-sign|RSAPrivateKey/],
  ['diffie-hellman / create-ecdh', /DiffieHellmanGroup|createECDH/],
  ['pbkdf2 / public-encrypt', /pbkdf2Sync|publicEncrypt/],
];
/** Also not in the Excel chunk (core-js still comes with jsPDF's canvg, which is not ExcelJS's business). */
const FORBIDDEN_IN_EXCEL = [
  ['regenerator-runtime', /regeneratorRuntime/],
  ['core-js', /__core-js_shared__/],
];

function files(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const js = files(dist).filter((f) => f.endsWith('.js'));
if (!js.length) {
  console.error(`check-bundle: no JavaScript in ${dist} – run vite build first.`);
  process.exit(1);
}
const problems = [];
let excelChunk = null;
for (const f of js) {
  const text = readFileSync(f, 'utf8');
  for (const [name, re] of FORBIDDEN) if (re.test(text)) problems.push(`${f.slice(dist.length + 1)}: ${name}`);
  // The ExcelJS chunk built from sources carries the CSV stub's message (build/shims/csv.cjs).
  if (text.includes('CSV through ExcelJS is not included')) excelChunk = f;
}
if (!excelChunk) problems.push('no chunk contains the Excel writer (expected the lazy ExcelJS chunk built from sources by build/exceljsLean.ts)');
else {
  const text = readFileSync(excelChunk, 'utf8');
  for (const [name, re] of FORBIDDEN_IN_EXCEL) if (re.test(text)) problems.push(`${excelChunk.slice(dist.length + 1)}: ${name}`);
}
if (problems.length) {
  console.error(`check-bundle: ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const kb = (statSync(excelChunk).size / 1024).toFixed(0);
console.log(`check-bundle: OK – ${js.length} chunks without node polyfills; Excel writer in ${excelChunk.slice(dist.length + 1)} (${kb} KB).`);
