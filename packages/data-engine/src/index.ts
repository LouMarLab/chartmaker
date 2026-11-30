/**
 * `@chartmaker/data-engine` – workbook reading (own XLSX reader), source detection, parsers for every
 * source format, normalisation, ISO-week and report calendars, the columnar store and query engine,
 * the `DataEngine` facade and a tiny typed worker RPC. Pure TypeScript: runs in Node and in a Web Worker.
 *
 * @packageDocumentation
 */
export { readUpload, readUploadDetailed, UnrecognisedFileError } from './read-upload';
export type { ReadUploadOptions, ParsedDataset } from './read-upload';
export { DataEngine } from './engine';
export type { DataEngineApi, DataEngineOptions } from './engine';
export { detectWorkbook, TEAM_SHEET_NAME_RE } from './detect';
export type { Detection } from './detect';
export { toRebalanceRows } from './rebalance-data';
export { pvaSlotAudit } from './pva/audit';
export type { SlotAudit, SlotAuditOptions } from './pva/audit';

export * from './calendar/index';
export * from './io/xlsx/index';

export {
  canonicalProject,
  copyKindOf,
  makeCountedMatcher,
  DEFAULT_COUNTED_HULLS,
  KNOWN_SHIP_NAMES,
} from './normalise/project';
export type { CanonicalProject } from './normalise/project';
export {
  DEFAULT_FAMILY_NAMES,
  NOT_COMPARABLE_CODES,
  classByRule,
  codeText,
  defaultComparable,
  expectedDepartment,
  familyOf,
  familyPrefix,
  isDepartmentCode,
  isSixHundreds,
  isSupervisorCode,
  splitBlockTitle,
} from './normalise/team';
export {
  TeamMasterBuilder,
  applyTeamOverrides,
  buildDimProject,
  buildDimWbs,
  projectLookup,
} from './model/dims';
export { ParseContext, classifySlot } from './parse/context';
export { wbsLevels, historyDuplicates, ASSIGNMENT_HEADERS, HISTORY_HEADERS } from './parse/p6';
export { PSR_REQUIRED_HEADERS } from './parse/psr';
export { locateBlocks } from './parse/pva-team-sheet';

export { TableStore } from './store/table-store';
export type { Column, NumColumn, CatColumn } from './store/column';
export { executeQuery, defaultMeasure, compareScalars, MAX_REFS_PER_ROW } from './query/execute';
export { applyFilters, resolveWeekRange, latestWeek, clauseFields } from './query/filter';
export type { Selection } from './query/filter';
export { facetField, facetAll, clauseTouches } from './query/facets';
export { resolveField, findFieldDef, fieldsForTable } from './query/fields';
export type { QueryContext, QueryEnv, QuerySource, ResolvedField } from './query/fields';
export { lttb } from './query/lttb';
export type { LttbResult } from './query/lttb';

export { exposeApi, createClient, transfer, collectTransferables, RemoteError } from './rpc/index';
export type { MessageEndpoint, Remote, RpcOptions, RpcRequest, RpcResponse } from './rpc/index';
