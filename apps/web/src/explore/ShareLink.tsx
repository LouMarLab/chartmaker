/**
 * Share-link UI (QA improvement 8): "Copy link" (clipboard, with a dialog showing the link when the clipboard is not
 * available), the long-link warning, the pending shared chart waiting for a compatible upload, and the "Load a …
 * file to see this chart" state.
 */
import { useEffect, useRef, type ReactElement } from 'react';
import { create } from 'zustand';
import type { ChartSpec, DatasetKind, DatasetMeta, FilterClause, FilterState } from '@chartmaker/contracts';
import { KIND_LABELS, tableForKind } from '../state/sessionStore';
import { toast } from '../state/toastStore';
import { Dialog, EmptyState } from '../components/ui';
import { UploadButton } from '../shell/Header';
import { useFilterStore } from '../filters/filterStore';
import { EXPLORE_CHART_ID } from './builderStore';
import { SHARE_URL_WARN, encodeSharedChart, sharedTable, shareUrl, shareableFilters, type SharedChart } from './shareLinkCodec';

interface ShareState {
  /** A decoded link waiting for a compatible dataset. */
  pending: SharedChart | null;
  /** Why the last link could not be opened. */
  error: string | null;
  /** The link shown in the dialog (clipboard unavailable, or on request). */
  dialogUrl: string | null;
  setPending(c: SharedChart | null): void;
  setError(e: string | null): void;
  showDialog(url: string | null): void;
}

/** Share-link state (in memory: a link holds configuration only, and nothing of it is stored). */
export const useShareLink = create<ShareState>((set) => ({
  pending: null,
  error: null,
  dialogUrl: null,
  setPending: (pending) => set({ pending, ...(pending ? { error: null } : {}) }),
  setError: (error) => set({ error }),
  showDialog: (dialogUrl) => set({ dialogUrl }),
}));

/** Dataset kinds whose table a shared chart reads. */
export function kindsForTable(c: SharedChart): DatasetKind[] {
  const table = sharedTable(c);
  return (Object.keys(KIND_LABELS) as DatasetKind[]).filter((k) => tableForKind(k) === table);
}

/** The loaded dataset a shared chart can be drawn on: the active one when compatible, else the newest compatible. */
export function compatibleDataset(c: SharedChart, datasets: readonly DatasetMeta[], activeId: string | null): DatasetMeta | undefined {
  const table = sharedTable(c);
  const fits = (d: DatasetMeta): boolean => tableForKind(d.kind) === table;
  const active = datasets.find((d) => d.id === activeId);
  if (active && fits(active)) return active;
  const preferred = [...datasets].reverse().find((d) => fits(d) && c.datasetKinds.includes(d.kind));
  return preferred ?? [...datasets].reverse().find(fits);
}

/** "a P6 assignments (Query2) or Rebalancing workbook" – the uploads a shared chart needs. */
export function neededFiles(c: SharedChart): string {
  const kinds = kindsForTable(c);
  const preferred = [...kinds].sort((a, b) => Number(c.datasetKinds.includes(b)) - Number(c.datasetKinds.includes(a)));
  const names = preferred.map((k) => KIND_LABELS[k]);
  return `a ${names.length <= 1 ? (names[0] ?? 'matching') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]!}`}`;
}

/** The filter state a chart link carries: the current filters, with a tile's own pinned filters as Explore's. */
export function linkFilters(state: FilterState, pinned?: { clauses: FilterClause[]; mode: 'merge' | 'override' }): string {
  if (!pinned?.clauses.length) return shareableFilters(state);
  return shareableFilters({ ...state, pinned: { ...state.pinned, [EXPLORE_CHART_ID]: pinned } });
}

/**
 * Builds the link for a chart and copies it. Long links (over {@link SHARE_URL_WARN} characters) are copied with a
 * warning; without clipboard access the link is shown in a dialog to copy by hand. Resolves to the link.
 */
export async function copyChartLink(spec: ChartSpec, datasetKinds: DatasetKind[], filters: string): Promise<string> {
  const chart = await encodeSharedChart({ spec, datasetKinds });
  const url = shareUrl(window.location.href, chart, filters);
  const long = url.length > SHARE_URL_WARN;
  try {
    if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
    await navigator.clipboard.writeText(url);
    if (long) toast('warning', 'Link copied – but it is long', `${url.length.toLocaleString('en-US')} characters: some mail and chat tools cut links above about 8,000. Simplify the formatting or filters if it does not open.`);
    else toast('success', 'Link copied', 'It opens this chart with its filters once the recipient has loaded a matching file. It holds no data.');
  } catch {
    if (long) toast('warning', 'The link is long', `${url.length.toLocaleString('en-US')} characters: some mail and chat tools cut links above about 8,000.`);
    useShareLink.getState().showDialog(url);
  }
  return url;
}

/** Copy-by-hand dialog for a chart link. */
export function ShareLinkDialog(): ReactElement {
  const url = useShareLink((s) => s.dialogUrl);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (url) setTimeout(() => ref.current?.select(), 0);
  }, [url]);
  return (
    <Dialog
      open={url !== null}
      onOpenChange={(o) => !o && useShareLink.getState().showDialog(null)}
      size="narrow"
      title="Link to this chart"
      description="The clipboard is not available here: copy the link below. It holds the chart's configuration and filters, never data."
      footer={
        <button type="button" className="btn primary" onClick={() => useShareLink.getState().showDialog(null)}>
          Done
        </button>
      }
    >
      <label htmlFor="share-url" className="sr-only">
        Chart link
      </label>
      <textarea id="share-url" ref={ref} className="input" readOnly rows={4} value={url ?? ''} style={{ width: '100%', fontFamily: 'var(--font-mono, monospace)', fontSize: 'var(--font-xs)' }} />
    </Dialog>
  );
}

/** Explore's state while a shared chart waits for a compatible upload. */
export function SharedChartWaiting({ chart }: { chart: SharedChart }): ReactElement {
  const title = typeof chart.spec.title === 'string' ? chart.spec.title : (chart.spec.title?.text ?? 'Shared chart');
  return (
    <EmptyState
      icon="chart"
      title={`Load ${neededFiles(chart)} file to see this chart`}
      action={
        <div className="row" style={{ justifyContent: 'center' }}>
          <UploadButton label="Choose files" />
          <button type="button" className="btn" onClick={() => useShareLink.getState().setPending(null)}>
            Discard the link
          </button>
        </div>
      }
    >
      <span data-testid="shared-chart-waiting">
        “{title}” was shared with you as a link: it holds the chart and its filters, not the data. Upload the matching file (it stays in this tab) and the
        chart opens.
      </span>
    </EmptyState>
  );
}

/** Notifies that a shared chart was restored. */
export function restoredToast(c: SharedChart): void {
  const title = typeof c.spec.title === 'string' ? c.spec.title : (c.spec.title?.text ?? 'chart');
  toast('success', 'Shared chart opened', `“${title}” with the link's filters.`);
}

/** Current filter state (for links). */
export function currentFilterState(): FilterState {
  return useFilterStore.getState().state;
}
