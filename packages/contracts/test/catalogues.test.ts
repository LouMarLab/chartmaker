import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_TABLES,
  CHECK_IDS,
  DATA_CONFIDENCE_COLOURS,
  DATA_CONFIDENCE_RATINGS,
  DEFINITION_SIZE_LIMITS,
  DEFINITION_TYPES,
  FIELD_CATALOGUE,
} from '../src';

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9%/÷−-]/g, '');

describe('FIELD_CATALOGUE', () => {
  it('has unique names and unambiguous synonyms', () => {
    const owner = new Map<string, string>();
    for (const f of FIELD_CATALOGUE) {
      for (const key of [f.name, ...f.synonyms].map(norm)) {
        const prev = owner.get(key);
        expect(
          prev === undefined || prev === f.name,
          `"${key}" maps to ${prev} and ${f.name}`,
        ).toBe(true);
        owner.set(key, f.name);
      }
    }
    expect(new Set(FIELD_CATALOGUE.map((f) => f.name)).size).toBe(FIELD_CATALOGUE.length);
  });

  it('is internally consistent', () => {
    const names = new Set(FIELD_CATALOGUE.map((f) => f.name));
    for (const f of FIELD_CATALOGUE) {
      expect(f.tables.length, f.name).toBeGreaterThan(0);
      for (const t of [...f.tables, ...Object.keys(f.columns ?? {})])
        expect(CANONICAL_TABLES).toContain(t);
      if (f.role === 'dimension') expect(f.defaultAgg, f.name).toBe('none');
      else {
        expect(f.unit, f.name).toBeDefined();
        expect(f.defaultAgg, f.name).not.toBe('none');
      }
      if (f.defaultAgg === 'ratio') {
        expect(f.ratioOf, f.name).toBeDefined();
        for (const n of f.ratioOf ?? []) expect(names.has(n), `${f.name} → ${n}`).toBe(true);
      }
    }
  });

  it('contains the semantic fields the brief and the templates rely on', () => {
    const names = new Set(FIELD_CATALOGUE.map((f) => f.name));
    for (const n of [
      'team',
      'isoWeek',
      'planned',
      'actual',
      'gap',
      'ratio',
      'project',
      'hull',
      'family',
      'department',
      'subTeam',
      'workstream',
      'class',
      'rating',
      'status',
      'location',
      'resource',
      'role',
      'wbsL1',
      'wbsL6',
      'budget',
      'actualHrs',
      'remaining',
      'eac',
      'growthPct',
      'floatWeeks',
      'reportWeek',
      'quarter',
      'month',
    ]) {
      expect(names.has(n), n).toBe(true);
    }
  });
});

describe('check catalogue', () => {
  it('has 101 unique, well-formed ids', () => {
    expect(CHECK_IDS).toHaveLength(101);
    expect(new Set(CHECK_IDS).size).toBe(CHECK_IDS.length);
    for (const id of CHECK_IDS) expect(id).toMatch(/^(PVA|P6|H|RB|X)-\d{2}$/);
  });

  it('matches the ids documented in docs/CHECKS.md', () => {
    const doc = readFileSync(join(import.meta.dirname, '../../../docs/CHECKS.md'), 'utf8');
    const documented = [...doc.matchAll(/^#### ((?:PVA|P6|H|RB|X)-\d{2}) /gm)].map((m) => m[1]);
    expect(documented).toEqual([...CHECK_IDS]);
  });

  it('has a colour for every rating', () => {
    expect(Object.keys(DATA_CONFIDENCE_COLOURS).sort()).toEqual(
      [...DATA_CONFIDENCE_RATINGS].sort(),
    );
  });
});

describe('definition constants', () => {
  it('size limits match the backend defaults (512 KB; 2 MB for dashboard, report, template)', () => {
    for (const t of DEFINITION_TYPES) {
      const big = t === 'dashboard' || t === 'report' || t === 'template';
      expect(DEFINITION_SIZE_LIMITS[t], t).toBe(big ? 2 * 1024 * 1024 : 512 * 1024);
    }
  });
});
