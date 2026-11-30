/**
 * Prints FIELD_CATALOGUE as a Markdown table (pasted into docs/DATA_DICTIONARY.md §4).
 *
 *   pnpm --filter @chartmaker/contracts exec tsx scripts/print-field-catalogue.ts
 */
import { FIELD_CATALOGUE } from '../src/data/fields';

const esc = (s: string): string => s.replace(/\|/g, '\\|');
console.log(
  '| Field | Label | Type | Role | Unit | Default agg | Tables (column if different) | Synonyms |',
);
console.log('|---|---|---|---|---|---|---|---|');
for (const f of FIELD_CATALOGUE) {
  const tables = f.tables
    .map((t) => (f.columns?.[t] ? `${t} (\`${f.columns[t]}\`)` : t))
    .join(', ');
  const agg =
    f.defaultAgg === 'ratio' && f.ratioOf ? `ratio(${f.ratioOf.join(', ')})` : f.defaultAgg;
  const extra = f.computedBy ? ` *(computed by ${f.computedBy})*` : '';
  console.log(
    `| \`${f.name}\` | ${esc(f.label)}${extra} | ${f.type} | ${f.role} | ${f.unit ?? ''} | ${agg} | ${esc(tables)} | ${esc(f.synonyms.join(', '))} |`,
  );
}
