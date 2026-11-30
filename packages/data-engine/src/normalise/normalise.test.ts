import { describe, expect, it } from 'vitest';
import { canonicalProject, copyKindOf, makeCountedMatcher, DEFAULT_COUNTED_HULLS } from './project';
import {
  classByRule,
  codeText,
  defaultComparable,
  expectedDepartment,
  familyOf,
  isDepartmentCode,
  isSupervisorCode,
  splitBlockTitle,
} from './team';
import { wbsLevels } from '../parse/p6';
import { buildDimProject, buildDimWbs } from '../model/dims';
import type { FactAssignment } from '@chartmaker/contracts';

describe('project-code canonicalisation (research B §6)', () => {
  it.each([
    ['S.040', 'S040', '', false, undefined],
    ['S040', 'S040', '', false, undefined],
    ['s.041', 'S041', '', false, undefined],
    ['S.040aa-1', 'S040', 'aa-1', true, 'copy'],
    ['S.036-2', 'S036', '2', true, 'copy'],
    ['S.038 - B4', 'S038', 'B4', true, 'partial'],
    ['S.037-JJS SIM', 'S037', 'JJS SIM', true, 'what-if'],
    ['038 - IMS - 12/25', 'S038', 'IMS - 12/25', true, 'snapshot-ims'],
    ['S.038  -  IMS - 5/25-Accom', 'S038', 'IMS - 5/25-Accom', true, 'snapshot-ims'],
    ['S.040 - REV 3 - 01/25', 'S040', 'REV 3 - 01/25', true, 'snapshot-revision'],
    ['S.040-Prefab', 'S040', 'Prefab', true, 'partial'],
    ['ST01', 'ST01', '', false, undefined],
    ['T.120', 'T120', '', false, undefined],
    ['S35', 'S035', '', false, undefined],
  ])('%s → %s', (raw, canonical, suffix, isCopy, kind) => {
    const c = canonicalProject(raw);
    expect(c).toMatchObject({ raw, canonical, suffix, isCopy, recognised: true });
    expect(c.copyKind).toBe(kind);
  });

  it('flags unrecognised codes and matches counted hulls case-insensitively', () => {
    expect(canonicalProject('ALL')).toMatchObject({
      canonical: 'ALL',
      recognised: false,
      isCopy: false,
    });
    expect(canonicalProject('12 x')).toMatchObject({ recognised: false });
    expect(copyKindOf('1')).toBe('copy');
    const counted = makeCountedMatcher(DEFAULT_COUNTED_HULLS);
    expect(counted(' s.040 ')).toBe(true);
    expect(counted('ST01')).toBe(false);
    expect(counted('T.120')).toBe(true);
  });

  it('builds dim_project with aliases, copies and ship names', () => {
    const d = buildDimProject({
      raws: ['S.040', 'S040', 'S.040aa-1', 'ALL', ''],
      isCounted: () => false,
    });
    expect(d.map((p) => p.key)).toEqual(['S040', 'S.040aa-1']);
    expect(d[0]).toMatchObject({
      aliases: ['S.040', 'S040'],
      name: 'CV3600 Aloha Class-L I',
      isCountedHull: false,
      isCopy: false,
    });
    expect(d[1]).toMatchObject({ isCopy: true, copyOf: 'S040', suffix: 'aa-1' });
  });
});

describe('team-code rules (DATA_DICTIONARY §1.8)', () => {
  it('families, departments, supervisors and classes', () => {
    expect(familyOf('612')).toBe('61');
    expect(familyOf('6100')).toBe('61');
    expect(familyOf('P600')).toBeNull();
    expect(familyOf('150')).toBeNull();
    expect(expectedDepartment('607')).toBe('P600');
    expect(expectedDepartment('612')).toBe('6100');
    expect(expectedDepartment('6900')).toBe('6900');
    expect(expectedDepartment('753')).toBe('7100');
    expect(expectedDepartment('150')).toBeNull();
    expect(isDepartmentCode('6100')).toBe(true);
    expect(isDepartmentCode('610')).toBe(false);
    expect(isSupervisorCode('610')).toBe(true);
    expect(isSupervisorCode('600')).toBe(false);
    expect(classByRule('711')).toBe('Fixed price');
    expect(classByRule('607')).toBe('Indirect');
    expect(classByRule('690')).toBe('Indirect');
    expect(classByRule('608')).toBe('Direct');
    expect(classByRule('6100')).toBeNull();
    expect(defaultComparable('612', 'Direct')).toBe(true);
    expect(defaultComparable('693', 'Direct')).toBe(false);
    expect(defaultComparable('612', 'Indirect')).toBe(false);
    expect(codeText(6100)).toBe('6100');
    expect(codeText('  P600 ')).toBe('P600');
    expect(codeText('')).toBeNull();
    expect(codeText(null)).toBeNull();
    expect(codeText(true)).toBe('TRUE');
  });

  it('splits block titles including the documented exceptions', () => {
    expect(splitBlockTitle('612 - General Services')).toEqual({
      code: '612',
      name: 'General Services',
    });
    expect(splitBlockTitle('654 -  Hull Erection Welding 2')).toEqual({
      code: '654',
      name: 'Hull Erection Welding 2',
    });
    expect(splitBlockTitle('754 T&C Marine Engineer')).toEqual({
      code: '754',
      name: 'T&C Marine Engineer',
    });
    expect(splitBlockTitle('Notes')).toBeNull();
  });
});

describe('WBS levels', () => {
  it('strips the dotted project prefix first and builds the tree', () => {
    expect(wbsLevels('S.040.07.Z01.DCNS.OUT.00', 'S.040')).toEqual([
      'S.040',
      '07',
      'Z01',
      'DCNS',
      'OUT',
      '00',
    ]);
    expect(wbsLevels('S.040', 'S.040')).toEqual(['S.040']);
    expect(wbsLevels('X.1.2', 'S.040')).toEqual(['X', '1', '2']);
    const rows = [
      {
        project: 'S.040',
        hull: 'S040',
        wbsLevels: ['S.040', '07', 'ZOO'],
        sourceRef: { fileName: 'f', sheet: 's' },
      },
      {
        project: 'S.040',
        hull: 'S040',
        wbsLevels: ['S.040', '07'],
        sourceRef: { fileName: 'f', sheet: 's' },
      },
      { project: 'S.040', hull: 'S040', wbsLevels: [], sourceRef: { fileName: 'f', sheet: 's' } },
    ] as unknown as FactAssignment[];
    const tree = buildDimWbs(rows);
    expect(tree.map((n) => `${n.path}:${n.assignmentCount}`)).toEqual([
      'S.040:0',
      'S.040.07:1',
      'S.040.07.ZOO:1',
    ]);
  });
});
