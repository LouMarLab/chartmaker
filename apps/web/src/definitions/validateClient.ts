/**
 * Client-side definition validation (m11): the same gates the backend applies – envelope and body JSON Schemas, the
 * per-type size limit and the row-data guard (`looksLikeRowData`) – before anything is written to the local
 * IndexedDB store or sent to the API. The validator (Ajv + schemas) is loaded on first use, off the main bundle.
 */
import { DefinitionsError } from './types';

/** Throws a 422 {@link DefinitionsError} when a definition envelope is invalid or carries row data. */
export async function assertValidDefinition(envelope: { type: string; name: string; body: unknown; [k: string]: unknown }, index?: number): Promise<void> {
  const { validateDefinition } = await import('@chartmaker/contracts/validation');
  const res = validateDefinition(envelope);
  if (res.ok) return;
  const at = index === undefined ? '' : `Item ${index + 1}: `;
  const rowData = res.issues.some((i) => i.kind === 'rowData');
  const picture = !rowData && res.issues.some((i) => i.kind === 'picture');
  const first = res.issues[0];
  const message = rowData
    ? `${at}this definition looks like it contains data rows. Definitions store chart settings only – never uploaded data.`
    : picture
      ? `${at}this definition contains a picture. Pictures stay in this browser tab and are not saved with charts.`
      : `${at}the definition is not valid: ${first ? `${first.path} ${first.message}` : 'unknown problem'}.`;
  throw new DefinitionsError(
    message,
    422,
    rowData ? 'rowData' : picture ? 'picture' : (first?.kind ?? 'schema'),
    res.issues.map((i) => ({ path: i.path, message: i.message, rule: i.kind })),
  );
}
