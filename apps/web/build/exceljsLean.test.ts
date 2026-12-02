/**
 * The ExcelJS build plugin's source rewrites (review n6). The bundle itself is checked after every build by
 * `scripts/check-bundle.mjs`; the Excel exports run in the e2e suites against that build.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exceljsLean, injectNodeGlobals, patchZipStream } from './exceljsLean';

const exceljsDir = dirname(createRequire(join(__dirname, '../../../packages/export/package.json')).resolve('exceljs/package.json'));

describe('exceljs-lean build plugin', () => {
  it('injects local bindings only for node globals a module uses and does not declare', () => {
    const out = injectNodeGlobals('const x = Buffer.from("a"); process.nextTick(f); setImmediate(g); global.y = 1;');
    expect(out.split('\n')[0]).toMatch(/var Buffer = require\(.*buffer.*\)\.Buffer;/);
    expect(out.split('\n')[0]).toContain('var process = require(');
    expect(out.split('\n')[0]).toContain('var setImmediate = require(');
    expect(out.split('\n')[0]).toContain('var global = globalThis;');
    // Declared or only a property name: left alone.
    expect(injectNodeGlobals("const { Buffer } = require('buffer'); Buffer.alloc(1);")).not.toContain('var Buffer');
    expect(injectNodeGlobals('x.process = 1; obj.global;')).toBe('x.process = 1; obj.global;');
    expect(injectNodeGlobals('const a = 1;')).toBe('const a = 1;');
  });

  it('patches ExcelJS 4.4.0 zip writer to JSZip uint8array output wrapped in a Buffer', () => {
    const src = readFileSync(join(exceljsDir, 'lib/utils/zip-stream.js'), 'utf8');
    const out = patchZipStream(src);
    expect(out).toContain("type: 'uint8array',");
    expect(out).not.toContain("type: 'nodebuffer'");
    expect(out).toContain('this.stream.end(Buffer.from(content.buffer, content.byteOffset, content.byteLength));');
    expect(() => patchZipStream('module.exports = {};')).toThrow(/no longer matches/);
  });

  it('resolves exceljs to its polyfill-free sources and stubs crypto / fs / CSV inside ExcelJS only', () => {
    const p = exceljsLean();
    expect(p.apply).toBe('build');
    const resolve = p.resolveId as (s: string, i?: string) => string | null;
    expect(resolve.call({}, 'exceljs', '/app/src/x.ts')).toBe(join(exceljsDir, 'lib/exceljs.bare.js'));
    const inside = join(exceljsDir, 'lib/doc/worksheet.js');
    expect(resolve.call({}, 'crypto', inside)).toMatch(/shims[\\/]crypto\.cjs$/);
    expect(resolve.call({}, 'fs', inside)).toMatch(/shims[\\/]fs\.cjs$/);
    expect(resolve.call({}, '../csv/csv', join(exceljsDir, 'lib/doc/workbook.js'))).toMatch(/shims[\\/]csv\.cjs$/);
    expect(resolve.call({}, 'events', inside)).toMatch(/events[\\/]events\.js$/);
    // Outside ExcelJS nothing changes.
    expect(resolve.call({}, 'crypto', '/app/src/x.ts')).toBeNull();
  });
});
