/**
 * Session state: loaded datasets (metadata only – rows stay in the worker), the last parse reports, the automatic
 * check run, user overrides (copy flags, team-master edits) and the active threshold profile.
 */
import { create } from 'zustand';
import type {
  CanonicalTableName,
  CheckRunSummary,
  DataOverrides,
  DatasetKind,
  DatasetMeta,
  DimProject,
  DimTeam,
  FieldDef,
  LoadResult,
  TeamMasterEdit,
  ThresholdProfileBody,
  UploadFile,
} from '@chartmaker/contracts';
import { EngineTimeoutError, getEngine, type EngineInfo } from '../integration/engineClient';
import { roleOf, unitOf, type SourceRole } from '../worker/sources';
import { toast, useToasts } from './toastStore';
import { useUnsaved } from './unsavedWork';
import { plural } from '../lib/format';

/** The fact table a dataset kind is analysed on. */
export function tableForKind(kind: DatasetKind | undefined): CanonicalTableName {
  switch (kind) {
    case 'p6-assignments':
    case 'rebalancing-workbook':
      return 'fact_assignment';
    case 'p6-history':
      return 'fact_history';
    case 'psr-raw':
      return 'fact_psr';
    default:
      return 'fact_weekly';
  }
}

/** Display names of dataset kinds. */
export const KIND_LABELS: Record<DatasetKind, string> = {
  'pva-workbook': 'Planned vs Actual workbook',
  'psr-raw': 'PSR long table',
  'p6-assignments': 'P6 assignments (Query2)',
  'p6-history': 'P6 history (Query3)',
  'rebalancing-workbook': 'Rebalancing workbook',
};

interface SessionState {
  engineInfo: EngineInfo | null;
  datasets: DatasetMeta[];
  activeDatasetId: string | null;
  /** Active dataset per source role (checks and rebalancing use its upload; default = most recently loaded). */
  activeSources: Partial<Record<SourceRole, string>>;
  fields: Record<string, FieldDef[]>;
  teams: DimTeam[];
  projects: DimProject[];
  lastLoad: LoadResult | null;
  reportOpen: boolean;
  loading: boolean;
  checking: boolean;
  checks: CheckRunSummary | null;
  overrides: DataOverrides;
  /** Active threshold profile (body) and its definition id/name. */
  profile: { id?: string; name: string; body: ThresholdProfileBody } | null;
  /** Where the active profile came from (team default at start-up, the user's preference, a pick in Settings). */
  profileSource: ProfileSource;
  /** Name of the team master applied at start-up, if any. */
  teamMasterName?: string;
  init(): Promise<void>;
  uploadFiles(files: File[]): Promise<LoadResult | null>;
  loadDemo(): Promise<LoadResult | null>;
  setActive(id: string): Promise<void>;
  removeDataset(id: string): Promise<void>;
  runChecks(opts?: { quiet?: boolean }): Promise<CheckRunSummary | null>;
  setProjectCopy(projectKey: string, isCopy: boolean | null): Promise<void>;
  setTeamEdits(edits: TeamMasterEdit[]): Promise<void>;
  setProfile(profile: SessionState['profile']): Promise<void>;
  setReportOpen(open: boolean): void;
}

/** Summarises a check run for a toast. */
export function summariseChecks(s: CheckRunSummary): { title: string; body: string; kind: 'success' | 'warning' } {
  const findings = s.results.flatMap((r) => r.findings);
  const high = findings.filter((f) => f.severity === 'high').length;
  const review = findings.filter((f) => f.severity === 'review').length;
  const info = findings.length - high - review;
  return {
    title: `Checks finished: ${plural(findings.length, 'finding')}`,
    body: `${high} high, ${review} review, ${info} info across ${plural(s.results.length, 'check')}.`,
    kind: high + review > 0 ? 'warning' : 'success',
  };
}

async function readFile(file: File, uploadedAt: string): Promise<UploadFile> {
  const bytes = await file.arrayBuffer();
  return { name: file.name, bytes, uploadedAt };
}

let profileGate: Promise<void> | null = null;

/** Installs the promise check runs wait for before using the built-in thresholds (start-up profile loading). */
export function setProfileGate(gate: Promise<void> | null): void {
  profileGate = gate;
  void gate?.then(() => {
    if (profileGate === gate) profileGate = null;
  });
}

/** Waits for the start-up profile, at most `ms` milliseconds (immediately when none is loading). */
export function waitForProfile(ms = 4000): Promise<void> {
  const gate = profileGate;
  if (!gate) return Promise.resolve();
  return Promise.race([gate, new Promise<void>((r) => setTimeout(r, ms))]);
}

/** Where the active threshold profile came from. */
export type ProfileSource = 'built-in' | 'team-default' | 'preferences' | 'user';

export const useSession = create<SessionState>((set, get) => {
  const refreshDims = async (): Promise<void> => {
    const engine = getEngine();
    const [datasets, teams, projects] = await Promise.all([engine.listDatasets(), engine.teams(), engine.projects()]);
    const fields: Record<string, FieldDef[]> = { ...get().fields };
    for (const d of datasets) if (!fields[d.id]) fields[d.id] = await engine.fields(d.id);
    let active = get().activeDatasetId;
    if (!active || !datasets.some((d) => d.id === active)) active = datasets[0]?.id ?? null;
    set({ datasets, teams, projects, fields, activeDatasetId: active });
    useUnsaved.getState().setDataLoaded(datasets.length > 0);
  };

  const setSources = async (sources: Partial<Record<SourceRole, string>>): Promise<void> => {
    set({ activeSources: sources });
    await getEngine().setActiveSources?.(sources);
  };

  const load = async (uploads: UploadFile[]): Promise<LoadResult | null> => {
    set({ loading: true });
    try {
      const result = await getEngine().load(uploads, get().overrides);
      await refreshDims();
      const firstNew = result.datasets[0]?.id;
      if (firstNew) set({ activeDatasetId: firstNew });
      // Newly loaded uploads become the active source of their role.
      const sources = { ...get().activeSources };
      for (const d of result.datasets) if (d.kind === 'p6-history') sources[roleOf(d.kind)] = d.id;
      for (const d of result.datasets) if (d.kind !== 'p6-history') sources[roleOf(d.kind)] = d.id;
      await setSources(sources);
      set({ lastLoad: result, reportOpen: true, loading: false });
      if (result.datasets.length > 0) void get().runChecks();
      else if (result.rejected.length) {
        toast('warning', `No dataset recognised in ${plural(result.rejected.length, 'file')}`, result.rejected[0]?.reason);
      }
      return result;
    } catch (e) {
      set({ loading: false });
      if (e instanceof EngineTimeoutError) {
        // The worker was replaced: nothing is loaded any more.
        set({ datasets: [], activeDatasetId: null, fields: {}, teams: [], projects: [], checks: null, activeSources: {}, lastLoad: null });
        useUnsaved.getState().setDataLoaded(false);
      }
      toast('error', 'Upload failed', e instanceof Error ? e.message : String(e));
      return null;
    }
  };

  return {
    engineInfo: null,
    datasets: [],
    activeDatasetId: null,
    activeSources: {},
    fields: {},
    teams: [],
    projects: [],
    lastLoad: null,
    reportOpen: false,
    loading: false,
    checking: false,
    checks: null,
    overrides: {},
    profile: null,
    profileSource: 'built-in',

    async init() {
      try {
        const info = await getEngine().engineInfo();
        set({ engineInfo: info });
      } catch {
        set({ engineInfo: { standIn: true, dataEngine: false, checks: false, rebalance: true } });
      }
    },

    async uploadFiles(files) {
      if (files.length === 0) return null;
      const now = new Date().toISOString();
      const uploads = await Promise.all(files.map((f) => readFile(f, now)));
      return load(uploads);
    },

    async loadDemo() {
      try {
        const { demoFiles } = await import('../integration/demoFiles');
        return get().uploadFiles(await demoFiles());
      } catch (e) {
        toast('error', 'Could not load the demo', e instanceof Error ? e.message : String(e));
        return null;
      }
    },

    async setActive(id) {
      set({ activeDatasetId: id });
      const d = get().datasets.find((x) => x.id === id);
      if (d && get().activeSources[roleOf(d.kind)] !== id) {
        const prevUnit = get().datasets.find((x) => x.id === get().activeSources[roleOf(d.kind)]);
        await setSources({ ...get().activeSources, [roleOf(d.kind)]: id });
        // Re-run the checks when the active upload of that role changed.
        if (!prevUnit || unitOf(prevUnit) !== unitOf(d)) void get().runChecks({ quiet: true });
      }
      if (!get().fields[id]) {
        const f = await getEngine().fields(id);
        set({ fields: { ...get().fields, [id]: f } });
      }
    },

    async removeDataset(id) {
      await getEngine().removeDataset(id);
      const fields = { ...get().fields };
      delete fields[id];
      set({ fields });
      await refreshDims();
      void get().runChecks({ quiet: true });
    },

    async runChecks(opts) {
      if (get().datasets.length === 0) {
        set({ checks: null });
        return null;
      }
      set({ checking: true });
      try {
        // The team-default profile may still be loading at start-up.
        if (!get().profile) await waitForProfile();
        const summary = await getEngine().runChecks(get().profile?.body);
        set({ checks: summary, checking: false });
        if (!opts?.quiet) {
          const s = summariseChecks(summary);
          useToasts.getState().push({
            kind: s.kind,
            title: s.title,
            body: s.body,
            action: { label: 'Open register', run: () => (window.location.hash = '#/checks') },
          });
        }
        return summary;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // A newer run replaced this one (m14): it reports its own result.
        if (/cancelled/i.test(msg)) return null;
        set({ checking: false });
        toast('error', 'Checks failed', msg);
        return null;
      }
    },

    async setProjectCopy(projectKey, isCopy) {
      const projectCopy = { ...(get().overrides.projectCopy ?? {}) };
      if (isCopy === null) delete projectCopy[projectKey];
      else projectCopy[projectKey] = isCopy;
      const overrides = { ...get().overrides, projectCopy };
      set({ overrides });
      useUnsaved.getState().setDirty('mappings', true);
      await getEngine().setOverrides(overrides);
      await refreshDims();
      await get().runChecks({ quiet: true });
    },

    async setTeamEdits(edits) {
      const overrides: DataOverrides = { ...get().overrides, teams: edits as Partial<DimTeam>[] };
      set({ overrides });
      useUnsaved.getState().setDirty('mappings', true);
      await getEngine().setOverrides(overrides);
      await refreshDims();
      await get().runChecks({ quiet: true });
    },

    async setProfile(profile) {
      // A pick in Settings overrides the start-up profile for this session.
      set({ profile, profileSource: profile ? 'user' : 'built-in' });
      await get().runChecks({ quiet: true });
    },

    setReportOpen(open) {
      set({ reportOpen: open });
    },
  };
});

/** Label of the active threshold profile and where it came from (shown on the Checks and Settings pages). */
export function profileLabel(profile: SessionState['profile'], source: ProfileSource): string {
  if (!profile) return 'Workbook defaults (built-in)';
  const from = source === 'team-default' ? 'team default' : source === 'preferences' ? 'your preference' : source === 'user' ? 'chosen for this session' : 'built-in';
  return `${profile.name} (${from})`;
}

/** The active dataset's metadata. */
export function useActiveDataset(): DatasetMeta | undefined {
  return useSession((s) => s.datasets.find((d) => d.id === s.activeDatasetId));
}
