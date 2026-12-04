/**
 * Share links with the chart configuration (QA improvement 8).
 *
 * "Copy link" in Explore puts `#/explore?chart=<config>&f=<filters>` on the clipboard. `chart` is the chart as a
 * saved chart definition holds it – the chart-engine `ChartSpec` with the builder's metadata (type, wells, measures
 * and aggregation, window, Top-N, gap mode, sort, inspector formatting, title) – plus the dataset kinds it was built
 * on. It is JSON, compressed with the browser's own `CompressionStream('deflate-raw')` and written as base64url,
 * prefixed with a format version: `1z…` (deflated) or `1j…` (plain JSON, for browsers without CompressionStream).
 * `f` is the filter state as the app already writes it (team codes, hulls, weeks – configuration, not data), minus
 * the dataset ids (they name uploads in the sender's tab only).
 *
 * The link never holds data rows or values computed from them: only the spec and the filters go in, and
 * {@link decodeSharedChart} checks the shape before anything is applied. Opening it restores the chart once a
 * compatible dataset is loaded (Explore shows "Load a … file to see this chart" until then).
 */
import type { CanonicalTableName, ChartSpec, DatasetKind, FilterState } from '@chartmaker/contracts';
import { encodeFilterState } from '../filters/model';
import { dropPictureData, restorePictures, stripPictures } from '../state/tabPictures';
import { fromChartSpec, toChartSpec } from './chartSpec';
import type { BuilderSpec } from './model';

/** URL parameter of the shared chart. */
export const SHARE_PARAM = 'chart';
/** Current format version (first character of the parameter). */
export const SHARE_VERSION = 1;
/** Links longer than this may be cut by mail and chat tools: the app warns. */
export const SHARE_URL_WARN = 8000;

/** A shared chart: its spec and the dataset kinds it was built on. */
export interface SharedChart {
  /** The chart spec (as a saved chart definition stores it). */
  spec: ChartSpec;
  /** Kinds of the dataset the chart was built on (the recipient needs one whose table matches). */
  datasetKinds: DatasetKind[];
}

/** A link that cannot be opened (damaged, cut, from a newer version …); `message` is shown to the user. */
export class ShareLinkError extends Error {}

const KINDS: ReadonlySet<string> = new Set(['pva-workbook', 'psr-raw', 'p6-assignments', 'p6-history', 'rebalancing-workbook']);
const TABLES: ReadonlySet<string> = new Set(['fact_weekly', 'fact_psr', 'fact_assignment', 'fact_history']);

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new ShareLinkError('The chart link is damaged (unexpected characters).');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Runs bytes through a (de)compression stream. */
async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(new Uint8Array(bytes));
      c.close();
    },
  });
  const reader = source.pipeThrough<Uint8Array>(stream).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** True when the browser compresses natively (CompressionStream with deflate-raw). */
export function canCompress(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

/** Encodes a shared chart for the `chart` parameter (`1z…` deflated, else `1j…`). */
export async function encodeSharedChart(c: SharedChart, opts: { compress?: boolean } = {}): Promise<string> {
  // Pictures stay in the tab (A-150): the link keeps a picture fill's settings and ref, never the picture.
  const json = JSON.stringify({ v: SHARE_VERSION, s: stripPictures(c.spec), k: c.datasetKinds });
  const bytes = new TextEncoder().encode(json);
  if ((opts.compress ?? true) && canCompress()) return `${SHARE_VERSION}z${bytesToBase64Url(await through(bytes, new CompressionStream('deflate-raw')))}`;
  return `${SHARE_VERSION}j${bytesToBase64Url(bytes)}`;
}

/** The shared chart of a builder spec on a dataset kind. */
export function sharedChartOf(spec: BuilderSpec, kind: DatasetKind | undefined): SharedChart {
  return { spec: toChartSpec(spec, 'explore'), datasetKinds: kind ? [kind] : [] };
}

/**
 * Decodes and checks the `chart` parameter. Throws {@link ShareLinkError} with a plain message for a damaged, cut,
 * unknown-version or malformed link; the caller shows it and changes nothing.
 */
export async function decodeSharedChart(param: string): Promise<SharedChart> {
  const version = /^(\d+)([zj])/.exec(param);
  if (!version) throw new ShareLinkError('The chart link is damaged or incomplete.');
  if (Number(version[1]) !== SHARE_VERSION) {
    throw new ShareLinkError(Number(version[1]) > SHARE_VERSION ? 'The chart link was made by a newer version of Chartmaker.' : 'The chart link uses an old format that is no longer supported.');
  }
  let raw: unknown;
  try {
    let bytes = base64UrlToBytes(param.slice(version[0].length));
    if (version[2] === 'z') {
      if (!canCompress()) throw new ShareLinkError('This browser cannot open compressed chart links.');
      bytes = await through(bytes, new DecompressionStream('deflate-raw'));
    }
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (e) {
    if (e instanceof ShareLinkError) throw e;
    throw new ShareLinkError('The chart link is damaged or incomplete (it may have been cut when it was copied).');
  }
  return checkShared(raw);
}

/** Shape check of a decoded link (never trusts the URL). */
function checkShared(raw: unknown): SharedChart {
  const bad = (why: string): never => {
    throw new ShareLinkError(`The chart link does not describe a chart (${why}).`);
  };
  if (typeof raw !== 'object' || raw === null) return bad('no content');
  const o = raw as { v?: unknown; s?: unknown; k?: unknown };
  if (o.v !== SHARE_VERSION) bad('wrong version');
  const s = o.s as Partial<ChartSpec> | undefined;
  if (!s || typeof s !== 'object' || s.specVersion !== 1 || typeof s.type !== 'string' || !s.encodings || typeof s.encodings !== 'object') bad('no chart spec');
  const kinds = Array.isArray(o.k) ? o.k.filter((k): k is DatasetKind => typeof k === 'string' && KINDS.has(k)) : [];
  // A link never brings a picture with it; a picture this tab still has comes back by its ref (A-150).
  const spec = restorePictures(dropPictureData(s as ChartSpec));
  const table = spec.app?.table;
  if (table !== undefined && !TABLES.has(table)) bad('unknown table');
  if (!fromChartSpec(spec)) bad('unreadable chart');
  return { spec, datasetKinds: kinds };
}

/** The builder spec of a shared chart. */
export function builderSpecOf(c: SharedChart): BuilderSpec {
  const b = fromChartSpec(c.spec);
  if (!b) throw new ShareLinkError('The chart link does not describe a chart.');
  return b;
}

/** The table a shared chart reads. */
export function sharedTable(c: SharedChart): CanonicalTableName {
  return builderSpecOf(c).table;
}

/** Filter state for a link: everything but the dataset ids (they name uploads in the sender's tab only). */
export function shareableFilters(state: FilterState): string {
  const global = { ...state.global };
  delete global.datasetIds;
  return encodeFilterState({ ...state, global });
}

/** The full link: `<page>#/explore?chart=…&f=…`. */
export function shareUrl(pageUrl: string, chart: string, filters: string): string {
  const base = pageUrl.split('#')[0]!;
  const qs = new URLSearchParams();
  qs.set(SHARE_PARAM, chart);
  if (filters) qs.set('f', filters);
  return `${base}#/explore?${qs.toString()}`;
}
