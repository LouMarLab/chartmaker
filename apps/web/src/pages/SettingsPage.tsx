/**
 * Settings: threshold profiles (every threshold editable, saved as `checkProfile` definitions, team default for
 * admins), appearance (theme, motion, palette editor with contrast check), and connection / engine status.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { CheckSeverity, PreferencesBody, ThresholdDef, ThresholdProfileBody, ThresholdValue } from '@chartmaker/contracts';
import { CHECK_DEFINITIONS, WORKBOOK_DEFAULTS_PROFILE, defaultThresholds, validateProfile } from '@chartmaker/checks';
import { PALETTES } from '@chartmaker/chart-engine';
import { profileLabel, useSession } from '../state/sessionStore';
import { useThemeStore, type MotionPreference, type ThemePreference } from '../theme/themeStore';
import { DARK, LIGHT, contrastRatio } from '../theme/tokens';
import { effectivePalette, readPalette, writePalette } from '../theme/palette';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { Segmented, Tabs } from '../components/ui';
import { toast } from '../state/toastStore';
import { APP_VERSION } from '../integration/exporters';
import { useChartPrefs, type BrushAction, type WheelZoom } from '../state/chartPrefs';

/** Sets one threshold in a profile body (only changed values are stored). */
export function setThreshold(body: ThresholdProfileBody, checkId: string, key: string, value: ThresholdValue): ThresholdProfileBody {
  return { ...body, values: { ...body.values, [checkId]: { ...(body.values[checkId] ?? {}), [key]: value } } };
}

const GROUP_LABELS: Record<string, string> = { PVA: 'Planned vs Actual / PSR', P6: 'P6 assignments', H: 'P6 history', RB: 'Rebalancing data', X: 'Cross-dataset' };

function ThresholdInput({ def, value, onChange, invalid }: { def: ThresholdDef; value: ThresholdValue; onChange(v: ThresholdValue): void; invalid?: string | undefined }): ReactElement {
  const isList = Array.isArray(def.default);
  const label = `${def.label}${def.unit && def.unit !== 'text' ? ` (${def.unit})` : ''}`;
  return (
    <label className="field" style={{ minWidth: 150, maxWidth: 220 }}>
      <span className="xs muted" title={def.description}>
        {label}
      </span>
      {def.options ? (
        <select className="select sm" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : (
        <input
          className="input sm"
          type={typeof def.default === 'number' ? 'number' : 'text'}
          step="any"
          min={def.min}
          max={def.max}
          aria-invalid={invalid ? true : undefined}
          value={Array.isArray(value) ? value.join(', ') : String(value)}
          onChange={(e) => {
            const raw = e.target.value;
            onChange(typeof def.default === 'number' ? Number(raw) : isList ? raw.split(',').map((x) => x.trim()).filter(Boolean) : raw);
          }}
        />
      )}
      {invalid ? <span className="xs" style={{ color: 'var(--c-danger)' }}>{invalid}</span> : null}
    </label>
  );
}

function ProfileEditor(): ReactElement {
  const profile = useSession((s) => s.profile);
  const profileSource = useSession((s) => s.profileSource);
  const setProfile = useSession((s) => s.setProfile);
  const user = useDefinitions((s) => s.user);
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const touch = useDefinitions((s) => s.touch);
  const [saved, setSaved] = useState<DefinitionRecord<ThresholdProfileBody>[]>([]);
  const [body, setBody] = useState<ThresholdProfileBody>(profile?.body ?? { values: {}, isTeamDefault: false });
  const [name, setName] = useState(profile?.name ?? 'My thresholds');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('PVA');
  useEffect(() => {
    void listDefinitions('checkProfile')
      .then((d) => setSaved(d as DefinitionRecord<ThresholdProfileBody>[]))
      .catch(() => undefined);
  }, [client, revision]);
  const defaults = useMemo(() => defaultThresholds(), []);
  const issues = useMemo(() => validateProfile(body), [body]);
  const issueOf = (checkId: string, key: string): string | undefined => issues.find((i) => i.checkId === checkId && i.key === key)?.message;
  const shown = CHECK_DEFINITIONS.filter((d) => d.group === group && (!q || `${d.id} ${d.name} ${d.description}`.toLowerCase().includes(q.toLowerCase())));
  const changed = Object.values(body.values).reduce((a, v) => a + Object.keys(v).length, 0);
  const saveProfile = async (asDefault: boolean): Promise<void> => {
    if (issues.length) {
      toast('warning', 'Fix the highlighted thresholds first', issues[0]!.message);
      return;
    }
    try {
      const existing = profile?.id ? saved.find((s) => s.id === profile.id) : undefined;
      const rec = existing
        ? await definitions().update(existing.id, { type: 'checkProfile', name, body }, existing.version)
        : await definitions().create({ type: 'checkProfile', name, body });
      if (asDefault) await definitions().setDefault(rec.id);
      touch();
      await setProfile({ id: rec.id, name: rec.name, body });
      toast('success', 'Threshold profile saved', asDefault ? 'Set as the team default.' : 'Checks re-ran with it.');
    } catch (e) {
      toast('error', 'Could not save the profile', e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <label htmlFor="profile-pick" className="small muted">
          Active profile
        </label>
        <select
          id="profile-pick"
          className="select"
          value={profile?.id ?? WORKBOOK_DEFAULTS_PROFILE.id}
          onChange={(e) => {
            const p = saved.find((s) => s.id === e.target.value);
            if (!p) {
              void setProfile(null);
              setBody({ values: {}, isTeamDefault: false });
              setName('My thresholds');
              return;
            }
            setBody(p.body);
            setName(p.name);
            void setProfile({ id: p.id, name: p.name, body: p.body });
          }}
        >
          <option value={WORKBOOK_DEFAULTS_PROFILE.id}>{WORKBOOK_DEFAULTS_PROFILE.name} (built-in)</option>
          {saved.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isTeamDefault ? ' (team default)' : ''}
            </option>
          ))}
        </select>
        <span className="xs muted">
          {CHECK_DEFINITIONS.length} checks · {changed} threshold(s) changed from the defaults
        </span>
        <span className="badge" data-testid="active-profile-settings">
          In use: {profileLabel(profile, profileSource)}
        </span>
      </div>
      <div className="row">
        <select className="select" aria-label="Check group" value={group} onChange={(e) => setGroup(e.target.value)}>
          {Object.entries(GROUP_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v} ({CHECK_DEFINITIONS.filter((d) => d.group === k).length})
            </option>
          ))}
        </select>
        <input className="input" type="search" placeholder="Search checks" aria-label="Search checks" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-wrap" tabIndex={0} style={{ maxHeight: 520 }}>
        <table className="table">
          <caption className="sr-only">Thresholds per check</caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">On</th>
              <th scope="col">Severity override</th>
              <th scope="col">Thresholds</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((d) => {
              const disabled = body.disabledChecks?.includes(d.id) ?? false;
              return (
                <tr key={d.id}>
                  <td style={{ minWidth: 180 }}>
                    <strong>{d.id}</strong> {d.name}
                    <div className="xs muted">{d.description}</div>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${d.id} enabled`}
                      checked={!disabled}
                      onChange={(e) => {
                        const set = new Set(body.disabledChecks ?? []);
                        if (e.target.checked) set.delete(d.id);
                        else set.add(d.id);
                        setBody({ ...body, disabledChecks: [...set] });
                      }}
                    />
                  </td>
                  <td>
                    <select
                      className="select sm"
                      aria-label={`${d.id} severity override`}
                      value={body.severityOverrides?.[d.id] ?? ''}
                      onChange={(e) => {
                        const o = { ...(body.severityOverrides ?? {}) };
                        if (e.target.value) o[d.id] = e.target.value as CheckSeverity;
                        else delete o[d.id];
                        setBody({ ...body, severityOverrides: o });
                      }}
                    >
                      <option value="">As defined</option>
                      <option value="info">Info</option>
                      <option value="review">Review</option>
                      <option value="high">High</option>
                    </select>
                  </td>
                  <td>
                    <div className="row" style={{ alignItems: 'flex-start' }}>
                      {d.thresholds.length === 0 ? <span className="xs muted">No thresholds</span> : null}
                      {d.thresholds.map((t) => (
                        <ThresholdInput
                          key={t.key}
                          def={t}
                          value={body.values[d.id]?.[t.key] ?? defaults[d.id]?.[t.key] ?? t.default}
                          invalid={issueOf(d.id, t.key)}
                          onChange={(v) => setBody(setThreshold(body, d.id, t.key, v))}
                        />
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row">
        <label htmlFor="profile-name" className="small muted">
          Profile name
        </label>
        <input id="profile-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="button" className="btn" disabled={issues.length > 0} onClick={() => void setProfile({ ...(profile?.id ? { id: profile.id } : {}), name, body })}>
          Try without saving
        </button>
        <button type="button" className="btn primary" onClick={() => void saveProfile(false)}>
          Save profile
        </button>
        {user?.isTeamAdmin ? (
          <button type="button" className="btn" onClick={() => void saveProfile(true)}>
            Save as team default
          </button>
        ) : null}
        {issues.length ? <span className="xs" style={{ color: 'var(--c-danger)' }} role="status">{issues.length} invalid value(s)</span> : null}
      </div>
    </div>
  );
}

function Appearance(): ReactElement {
  const pref = useThemeStore((s) => s.preference);
  const motion = useThemeStore((s) => s.motion);
  const scheme = useThemeStore((s) => s.scheme);
  const setPreference = useThemeStore((s) => s.setPreference);
  const setMotion = useThemeStore((s) => s.setMotion);
  const { brushAction, wheelZoom, setBrushAction, setWheelZoom, distinctPatterns, setDistinctPatterns } = useChartPrefs();
  const [overrides, setOverrides] = useState(readPalette());
  const colours = effectivePalette(scheme, overrides);
  const bg = scheme === 'dark' ? DARK.chartBg : LIGHT.chartBg;
  const savePrefs = async (): Promise<void> => {
    const body: PreferencesBody = { theme: pref, motion };
    try {
      // One preferences record per user: only ever the user's own (m8).
      const existing = (await definitions().list({ type: 'preferences', owner: 'me', includeBody: true, pageSize: 1 })).items[0];
      if (existing) await definitions().update(existing.id, { type: 'preferences', name: 'Preferences', body: { ...(existing.body as PreferencesBody), ...body } }, existing.version);
      else await definitions().create({ type: 'preferences', name: 'Preferences', body });
      toast('success', 'Preferences saved');
    } catch (e) {
      toast('error', 'Could not save preferences', e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Segmented
        label="Theme"
        hideLabel={false}
        value={pref}
        options={[
          { value: 'system', label: 'Follow system' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
        onChange={(v) => setPreference(v as ThemePreference)}
      />
      <Segmented
        label="Motion"
        hideLabel={false}
        value={motion}
        options={[
          { value: 'system', label: 'Follow system' },
          { value: 'reduce', label: 'Reduce' },
          { value: 'full', label: 'Full' },
        ]}
        onChange={(v) => setMotion(v as MotionPreference)}
      />
      <Segmented
        label="Brush on a week axis"
        hideLabel={false}
        value={brushAction}
        options={[
          { value: 'filter', label: 'Filter to the weeks' },
          { value: 'zoom', label: 'Zoom to the weeks' },
        ]}
        onChange={(v) => setBrushAction(v as BrushAction)}
      />
      <Segmented
        label="Mouse wheel over a chart"
        hideLabel={false}
        value={wheelZoom}
        options={[
          { value: 'focus-or-modifier', label: 'Zoom when focused or with Ctrl/⌘' },
          { value: 'never', label: 'Always scroll the page' },
        ]}
        onChange={(v) => setWheelZoom(v as WheelZoom)}
      />
      <Segmented
        label="Don't rely on colour alone"
        hideLabel={false}
        value={distinctPatterns ? 'on' : 'off'}
        options={[
          { value: 'off', label: 'Colours only' },
          { value: 'on', label: 'Add patterns, dashes and marker shapes' },
        ]}
        onChange={(v) => setDistinctPatterns(v === 'on')}
      />
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="section-label">Chart palette ({scheme})</legend>
        <p className="xs muted" style={{ margin: 0 }}>
          Colour-blind-safe defaults. Changes apply to every chart in this browser; contrast against the chart background is shown (3:1 or more recommended for marks).
        </p>
        <div className="row">
          {colours.map((c, i) => {
            const ratio = /^#[0-9a-f]{6}$/i.test(c) ? contrastRatio(c, bg) : null;
            return (
              <label key={i} className="field" style={{ alignItems: 'center' }}>
                <input
                  type="color"
                  aria-label={`Series colour ${i + 1}`}
                  value={/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'}
                  onChange={(e) => {
                    const next = { ...overrides, [scheme]: [...overrides[scheme]] };
                    next[scheme][i] = e.target.value;
                    setOverrides(next);
                    writePalette(next);
                  }}
                  style={{ width: 40, height: 32, border: 0, background: 'none' }}
                />
                <span className="xs" style={{ color: ratio !== null && ratio < 3 ? 'var(--c-danger)' : 'var(--c-text-muted)' }}>{ratio ? `${ratio.toFixed(1)}:1` : ''}</span>
              </label>
            );
          })}
        </div>
        <div>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              const next = { ...overrides, [scheme]: [] };
              setOverrides(next);
              writePalette(next);
            }}
          >
            Reset palette
          </button>
        </div>
        {colours.some((c) => /^#[0-9a-f]{6}$/i.test(c) && contrastRatio(c, bg) < 3) ? (
          <p className="xs" role="note" style={{ margin: 0 }}>
            Some colours are below 3:1 against the chart background. The Accessible contrast colours reach 4.5:1 in light and dark themes.{' '}
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                const acc = PALETTES['accessibleContrast'];
                if (!acc) return;
                const n = colours.length;
                const next = { light: acc.light.slice(0, n), dark: (acc.dark ?? acc.light).slice(0, n) };
                setOverrides(next);
                writePalette(next);
              }}
            >
              Use accessible contrast colours
            </button>
          </p>
        ) : null}
      </fieldset>
      <div>
        <button type="button" className="btn primary" onClick={() => void savePrefs()}>
          Save preferences
        </button>
      </div>
    </div>
  );
}

function Connection(): ReactElement {
  const client = useDefinitions((s) => s.client);
  const user = useDefinitions((s) => s.user);
  const reason = useDefinitions((s) => s.reason);
  const connect = useDefinitions((s) => s.connect);
  const connecting = useDefinitions((s) => s.connecting);
  const engine = useSession((s) => s.engineInfo);
  return (
    <dl className="stack small" style={{ gap: 8 }}>
      <div>
        <dt className="muted">Definitions are saved</dt>
        <dd style={{ margin: 0 }}>{client?.mode === 'remote' ? 'on the server (/api/definitions)' : `in this browser (IndexedDB)${reason ? ` – server not reachable: ${reason}` : ''}`}</dd>
      </div>
      <div>
        <dt className="muted">Signed in as</dt>
        <dd style={{ margin: 0 }}>
          {user ? `${user.displayName} (${user.id})${user.isTeamAdmin ? ', team admin' : ''}` : '–'}
        </dd>
      </div>
      <div>
        <button type="button" className="btn sm" disabled={connecting} onClick={() => void connect()}>
          Retry connection
        </button>
      </div>
      <div>
        <dt className="muted">Analysis engine</dt>
        <dd style={{ margin: 0 }}>
          {engine
            ? `Data engine${engine.checks ? ' + check library' : ' + interim checks (the full check library is being integrated)'}${engine.rebalance ? ' + rebalancing' : ''} in a Web Worker`
            : 'Starting…'}
        </dd>
      </div>
      <div>
        <dt className="muted">Version</dt>
        <dd style={{ margin: 0 }}>Chartmaker {APP_VERSION}. Uploaded data stays in this browser tab and is never sent to a server; reloading or closing the tab clears it. Only definitions are saved.</dd>
      </div>
    </dl>
  );
}

/** The Settings page. */
export default function SettingsPage(): ReactElement {
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Settings</h1>
          <p>Threshold profiles, appearance and connection.</p>
        </div>
      </div>
      <Tabs
        label="Settings sections"
        tabs={[
          { value: 'profiles', label: 'Threshold profiles', content: <ProfileEditor /> },
          { value: 'appearance', label: 'Theme and palette', content: <Appearance /> },
          { value: 'connection', label: 'Connection', content: <Connection /> },
        ]}
      />
    </div>
  );
}
