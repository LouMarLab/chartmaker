/**
 * Vite build plugin: bundles ExcelJS from its CommonJS sources (`exceljs/lib/exceljs.bare.js`) instead of the
 * prebuilt browserify bundle (`dist/exceljs.min.js`, the package's `browser` entry), so the lazy-loaded Excel export
 * chunk no longer carries browserify's node polyfills – `crypto-browserify` with `elliptic`, `bn.js`, `asn1.js`,
 * `browserify-sign`, `diffie-hellman`, `pbkdf2`, `public-encrypt`, `core-js` and `regenerator-runtime` (review n6).
 *
 * What ExcelJS's write path really needs is supplied explicitly:
 * - `buffer` (npm `buffer`) and `events` (npm `events`); `stream` → ExcelJS's own `readable-stream`;
 * - `crypto` → a stub that throws: ExcelJS uses it only for password-protected sheets (`worksheet.protect`), which
 *   Chartmaker never calls;
 * - `fs` → an empty stub (file I/O is node-only; we write to a buffer);
 * - `../csv/csv` → a stub (CSV import/export through ExcelJS is not used; the app writes CSV itself), which keeps
 *   `fast-csv` out;
 * - the globals `Buffer`, `process` (`nextTick`, `browser`), `global` and `setImmediate` are injected as local
 *   bindings into the CommonJS modules of ExcelJS and readable-stream that use them (no global `define`);
 * - ExcelJS's zip writer asks JSZip for a `nodebuffer`, which JSZip's browser build only supports when a global
 *   `Buffer` exists (browserify provided one): it is patched to ask for a `uint8array` and wrap the result in a
 *   `Buffer` (`patchZipStream`, checked against ExcelJS 4.4.0; the build fails if the source no longer matches).
 *
 * Applies to `vite build` only; `vite dev` and Vitest keep the package's own entries.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const SHIMS = join(here, 'shims');
const fromWeb = createRequire(join(here, '..', 'package.json'));
const fromExport = createRequire(join(here, '..', '..', '..', 'packages', 'export', 'package.json'));

/** Absolute path of ExcelJS's polyfill-free CommonJS entry. */
const EXCELJS_BARE = join(dirname(fromExport.resolve('exceljs/package.json')), 'lib', 'exceljs.bare.js');
const EXCELJS_LIB = `${dirname(EXCELJS_BARE)}/`;

/** Packages whose CommonJS sources get the injected globals. */
const INJECT_IN = /[\\/]node_modules[\\/](?:\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(?:exceljs|readable-stream|string_decoder|safe-buffer)[\\/]/;

/** Node built-ins the ExcelJS write path imports, mapped to browser modules. */
function builtinTarget(source: string, importer: string): string | null {
  switch (source) {
    case 'buffer':
    case 'buffer/':
      return fromWeb.resolve('buffer/');
    case 'events':
      return fromWeb.resolve('events/');
    case 'stream': {
      const req = createRequire(EXCELJS_BARE);
      return req.resolve('readable-stream');
    }
    case 'crypto':
      return join(SHIMS, 'crypto.cjs');
    case 'fs':
      return join(SHIMS, 'fs.cjs');
    case '../csv/csv':
      return importer.startsWith(EXCELJS_LIB) ? join(SHIMS, 'csv.cjs') : null;
    default:
      return null;
  }
}

const GLOBALS: { name: string; decl: string }[] = [
  { name: 'Buffer', decl: `var Buffer = require(${JSON.stringify(fromWeb.resolve('buffer/'))}).Buffer;` },
  { name: 'process', decl: `var process = require(${JSON.stringify(join(SHIMS, 'process.cjs'))});` },
  { name: 'setImmediate', decl: `var setImmediate = require(${JSON.stringify(join(SHIMS, 'process.cjs'))}).setImmediate;` },
  { name: 'global', decl: 'var global = globalThis;' },
];

/** Prepends local bindings for the node globals a CommonJS module uses but does not declare. Exported for tests. */
export function injectNodeGlobals(code: string): string {
  const lines: string[] = [];
  for (const g of GLOBALS) {
    const used = new RegExp(`(?<![.\\w$])${g.name}(?![\\w$])`).test(code);
    const declared = new RegExp(`\\b(?:var|let|const|function|class)\\s+(?:\\{[^}]*\\b${g.name}\\b[^}]*\\}|${g.name}\\b)`).test(code);
    if (used && !declared) lines.push(g.decl);
  }
  return lines.length ? `${lines.join(' ')}\n${code}` : code;
}

/** ExcelJS's `lib/utils/zip-stream.js` without the global-`Buffer` assumption (see the module comment). Exported for tests. */
export function patchZipStream(code: string): string {
  const type = "type: 'nodebuffer',";
  const end = 'this.stream.end(content);';
  if (!code.includes(type) || !code.includes(end)) throw new Error('exceljs-lean: lib/utils/zip-stream.js no longer matches ExcelJS 4.4.0 – review build/exceljsLean.ts');
  return code
    .replace(type, "type: 'uint8array',")
    .replace(end, 'this.stream.end(Buffer.from(content.buffer, content.byteOffset, content.byteLength));');
}

/** The plugin (build only). */
export function exceljsLean(): Plugin {
  return {
    name: 'chartmaker:exceljs-lean',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'exceljs') return EXCELJS_BARE;
      if (!importer || !INJECT_IN.test(importer)) return null;
      return builtinTarget(source, importer);
    },
    transform(code, id) {
      if (!INJECT_IN.test(id) || !/\.c?js$/.test(id.split('?')[0] ?? '')) return null;
      const src = /[\\/]exceljs[\\/]lib[\\/]utils[\\/]zip-stream\.js$/.test(id.split('?')[0] ?? '') ? patchZipStream(code) : code;
      const out = injectNodeGlobals(src);
      return out === code ? null : { code: out, map: null };
    },
  };
}
