/** The application shell: header, filter panel, centre canvas (the routed page) and inspector. */
import { lazy, Suspense, useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { Header } from './shell/Header';
import { Toaster } from './shell/Toaster';
import { ParseReportDialog } from './shell/ParseReportDialog';
import { DuplicateUploadDialog } from './shell/DuplicateUploadDialog';
import { ShortcutsDialog } from './shell/ShortcutsDialog';
import { useGlobalShortcuts, usePaneMode, useShell } from './shell/shortcuts';
import type { PaneMode } from './shell/panes';
import { useElementWidth } from './lib/useElementWidth';
import { useInspectorSlot } from './shell/Inspector';
import { FilterPanel } from './filters/FilterPanel';
import { activeCount } from './filters/model';
import { useFilterStore } from './filters/filterStore';
import { useRouter } from './router/router';
import { IconButton, Skeleton, TooltipProvider } from './components/ui';
import { HomePage } from './pages/HomePage';
import { ExportOptionsDialog } from './exports/ExportOptionsDialog';

const ExplorePage = lazy(() => import('./pages/ExplorePage'));
const DashboardsPage = lazy(() => import('./pages/DashboardsPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const ChecksPage = lazy(() => import('./pages/ChecksPage'));
const ReconcilePage = lazy(() => import('./pages/ReconcilePage'));
const InsightsPage = lazy(() => import('./pages/InsightsPage'));
const RebalancingPage = lazy(() => import('./pages/RebalancingPage'));
const DataPage = lazy(() => import('./pages/DataPage'));
const TemplatesPage = lazy(() => import('./pages/TemplatesPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const HelpPage = lazy(() => import('./pages/HelpPage'));

const PAGES: Record<string, () => ReactElement> = {
  '/': () => <HomePage />,
  '/explore': () => <ExplorePage />,
  '/dashboards': () => <DashboardsPage />,
  '/reports': () => <ReportsPage />,
  '/checks': () => <ChecksPage />,
  '/reconcile': () => <ReconcilePage />,
  '/insights': () => <InsightsPage />,
  '/rebalancing': () => <RebalancingPage />,
  '/data': () => <DataPage />,
  '/templates': () => <TemplatesPage />,
  '/settings': () => <SettingsPage />,
  '/help': () => <HelpPage />,
};

function NotFound(): ReactElement {
  return (
    <div className="empty">
      <h1>Page not found</h1>
      <p>
        <a href="#/">Go to Home</a>
      </p>
    </div>
  );
}

/** Label of a pane's toggle button for its mode. */
function toggleLabel(mode: PaneMode, noun: string): string {
  return mode === 'docked' ? `Collapse ${noun}` : mode === 'overlay' ? `Close ${noun}` : `Expand ${noun}`;
}

/** Moves focus into a pane when it opens as an overlay drawer, and back to its toggle when the drawer closes. */
function useOverlayFocus(mode: PaneMode, panel: RefObject<HTMLElement | null>): void {
  const prev = useRef(mode);
  useEffect(() => {
    if (mode === 'overlay' && prev.current !== 'overlay') panel.current?.querySelector<HTMLElement>('.side-panel-body')?.focus({ preventScroll: true });
    if (prev.current === 'overlay' && mode === 'collapsed' && panel.current?.contains(document.activeElement) === false) {
      panel.current.querySelector<HTMLElement>('.side-panel-header button')?.focus({ preventScroll: true });
    }
    prev.current = mode;
  }, [mode, panel]);
}

function FilterSide(): ReactElement {
  const mode = usePaneMode('filters');
  const collapsed = mode === 'collapsed';
  const toggle = useShell((s) => s.toggleFilters);
  const panel = useRef<HTMLElement>(null);
  useOverlayFocus(mode, panel);
  const searchRequested = useShell((s) => s.searchRequested);
  const count = useFilterStore((s) => activeCount(s.state));
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const first = useRef(searchRequested);
  useEffect(() => {
    if (searchRequested !== first.current) requestAnimationFrame(() => searchRef.current?.focus());
  }, [searchRequested]);
  return (
    <aside ref={panel} className="side-panel left" data-collapsed={collapsed} data-mode={mode} aria-labelledby="filters-heading" id="filters">
      <div className="side-panel-header">
        <IconButton icon={collapsed ? 'chevronRight' : 'chevronLeft'} label={toggleLabel(mode, 'filters')} shortcut="[" onClick={toggle} aria-expanded={!collapsed} aria-controls="filter-panel-body" />
        <h2 id="filters-heading">Filters</h2>
        {collapsed ? (
          <span className="badge accent" title={`${count} active filters`}>
            {count}
            <span className="sr-only"> active filters</span>
          </span>
        ) : count ? (
          <span className="badge accent collapsible-extra">{count} active</span>
        ) : null}
      </div>
      <div className="side-panel-body" id="filter-panel-body" tabIndex={-1}>
        <input ref={searchRef} className="input" type="search" placeholder="Search values (/)" aria-label="Search filter values" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
        <FilterPanel search={search} />
      </div>
    </aside>
  );
}

function InspectorSide(): ReactElement {
  const mode = usePaneMode('inspector');
  const collapsed = mode === 'collapsed';
  const toggle = useShell((s) => s.toggleInspector);
  const panel = useRef<HTMLElement>(null);
  useOverlayFocus(mode, panel);
  const setEl = useInspectorSlot((s) => s.setEl);
  const title = useInspectorSlot((s) => s.title);
  return (
    <aside ref={panel} className="side-panel right" data-collapsed={collapsed} data-mode={mode} aria-labelledby="inspector-heading" id="inspector">
      <div className="side-panel-header">
        <IconButton icon={collapsed ? 'chevronLeft' : 'chevronRight'} label={toggleLabel(mode, 'inspector')} shortcut="]" onClick={toggle} aria-expanded={!collapsed} aria-controls="inspector-body" />
        <h2 id="inspector-heading">{title ?? 'Inspector'}</h2>
      </div>
      <div className="side-panel-body" id="inspector-body" tabIndex={-1}>
        <div ref={setEl} data-testid="inspector-mount" />
        {!title ? <p className="small muted">Select a chart, tile or report item to see its settings here.</p> : null}
      </div>
    </aside>
  );
}

/** The app. */
export function App(): ReactElement {
  useGlobalShortcuts();
  const path = useRouter((s) => s.path);
  const filtersMode = usePaneMode('filters');
  const inspectorMode = usePaneMode('inspector');
  // Panes collapse automatically when the canvas would get too narrow (CM-17): measure the workspace.
  const [workspaceRef, workspaceWidth] = useElementWidth<HTMLDivElement>();
  useEffect(() => useShell.getState().setWorkspaceWidth(workspaceWidth), [workspaceWidth]);
  const Page = PAGES[path] ?? NotFound;
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // Move focus to the page on navigation (announces the new page to screen readers).
    mainRef.current?.focus({ preventScroll: true });
    mainRef.current?.scrollTo?.({ top: 0 });
  }, [path]);
  return (
    <TooltipProvider>
      <a className="skip-link" href="#main" onClick={(e) => (e.preventDefault(), mainRef.current?.focus())}>
        Skip to main content
      </a>
      <div className="app">
        <Header />
        <div ref={workspaceRef} className="workspace" data-filters={filtersMode} data-inspector={inspectorMode}>
          <FilterSide />
          <main id="main" className="canvas" ref={mainRef} tabIndex={-1} aria-label="Canvas">
            <Suspense fallback={<Skeleton count={6} height={24} />}>
              <Page />
            </Suspense>
          </main>
          <InspectorSide />
        </div>
      </div>
      <Toaster />
      <ParseReportDialog />
      <DuplicateUploadDialog />
      <ShortcutsDialog />
      <ExportOptionsDialog />
    </TooltipProvider>
  );
}
