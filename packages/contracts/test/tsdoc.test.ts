import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { listSourceFiles } from '../scripts/schema-gen';

/** Every exported declaration in src/ (types, interfaces, constants, functions) must carry TSDoc. */
describe('TSDoc coverage', () => {
  it('documents every exported declaration', () => {
    const missing: string[] = [];
    for (const file of listSourceFiles()) {
      const sf = ts.createSourceFile(
        file,
        ts.sys.readFile(file) ?? '',
        ts.ScriptTarget.Latest,
        true,
      );
      for (const stmt of sf.statements) {
        if (!ts.canHaveModifiers(stmt)) continue;
        const exported = ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
        if (!exported) continue;
        const names: string[] = [];
        if (
          ts.isInterfaceDeclaration(stmt) ||
          ts.isTypeAliasDeclaration(stmt) ||
          ts.isFunctionDeclaration(stmt) ||
          ts.isEnumDeclaration(stmt) ||
          ts.isClassDeclaration(stmt)
        ) {
          names.push(stmt.name?.text ?? '<anonymous>');
        } else if (ts.isVariableStatement(stmt)) {
          names.push(...stmt.declarationList.declarations.map((d) => d.name.getText(sf)));
        } else continue;
        const hasDoc = ts.getJSDocCommentsAndTags(stmt).some((d) => ts.isJSDoc(d));
        if (!hasDoc) missing.push(`${file.split('/src/')[1]}: ${names.join(', ')}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
