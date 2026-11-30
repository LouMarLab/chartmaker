/**
 * Settings: threshold profiles (every threshold editable, saved as `checkProfile` definitions, team default for
 * admins), appearance (theme, motion, palette editor with contrast check), and connection / engine status.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { CheckSeverity, PreferencesBody, ThresholdProfileBody, ThresholdValue } from '@chartmaker/contracts';
import { useSession } from '../state/sessionStore';
import { useThemeStore, type MotionPreference, type ThemePreference } from '../theme/themeStore';
import { DARK, LIGHT, contrastRatio } from '../theme/tokens';
import { effectivePalette, readPalette, writePalette } from '../theme/palette';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { Segmented, Tabs } from '../components/ui';
import { toast } from '../state/toastStore';
import { APP_VERSION } from '../integration/exporters';

/** Sets one threshold in a profile body (only changed values are stored). */
export function setThreshold(body: ThresholdProfileBody, checkId: string, key: string, value: ThresholdValue): ThresholdProfileBody {
  return { ...body, values: { ...body.values, [checkId]: { ...(body.values[checkId] ?? {}), [key]: value } } };
}

function ProfileEditor(): ReactElement {
  const checks = useSession((s) => s.checks);
  const profile = useSession((s) => s.profile);
  const setProfile = useSession((s) => s.setProfile);
  const user = useDefinitions((s) => s.user);
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const touch = useDefinitions((s) => s.touch);
  const [saved, setSaved] = useState<DefinitionRecord<ThresholdProfileBody>[]>([]);
  const [body, setBody] = useState<ThresholdProfileBody>(profile?.body ?? { values: {}, isTeamDefault: false });
  const [name, setName] = useState(profile?.name ?? 'My thresholds');
  useEffect(() => {
    void listDefinitions('checkProfile')
      .then((d) => setSaved(d as DefinitionRecord<ThresholdProfileBody>[]))
      .catch(() => undefined);
  }, [client, revision]);
  const rows = useMemo(
    () =>
      (checks?.results ?? []).map((r) => ({
        checkId: r.checkId,
        thresholds: Object.entries(r.thresholdsUsed),
      })),
    [checks],
  );
  const saveProfile = async (asDefault: boolean): Promise<void> => {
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
          value={profile?.id ?? ''}
          onChange={(e) => {
            const p = saved.find((s) => s.id === e.target.value);
            if (!p) {
              void setProfile(null);
              setBody({ values: {}, isTeamDefault: false });
              return;
            }
            setBody(p.body);
            setName(p.name);
            void setProfile({ id: p.id, name: p.name, body: p.body });
          }}
        >
          <option value="">Built-in defaults</option>
          {saved.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isTeamDefault ? ' (team default)' : ''}
            </option>
          ))}
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="small muted">Load data to list the checks and their thresholds. Profiles store only the values you change.</p>
      ) : (
        <div className="table-wrap" tabIndex={0} style={{ maxHeight: 460 }}>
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
              {rows.map((r) => {
                const disabled = body.disabledChecks?.includes(r.checkId) ?? false;
                return (
                  <tr key={r.checkId}>
                    <td>{r.checkId}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${r.checkId} enabled`}
                        checked={!disabled}
                        onChange={(e) => {
                          const set = new Set(body.disabledChecks ?? []);
                          if (e.target.checked) set.delete(r.checkId);
                          else set.add(r.checkId);
                          setBody({ ...body, disabledChecks: [...set] });
                        }}
                      />
                    </td>
                    <td>
                      <select
                        className="select sm"
                        aria-label={`${r.checkId} severity override`}
                        value={body.severityOverrides?.[r.checkId] ?? ''}
                        onChange={(e) => {
                          const o = { ...(body.severityOverrides ?? {}) };
                          if (e.target.value) o[r.checkId] = e.target.value as CheckSeverity;
                          else delete o[r.checkId];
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
                      <div className="row">
                        {r.thresholds.length === 0 ? <span className="xs muted">No thresholds</span> : null}
                        {r.thresholds.map(([k, def]) => {
                          const cur = body.values[r.checkId]?.[k] ?? def;
                          const isNum = typeof def === 'number';
                          return (
                            <label key={k} className="field" style={{ minWidth: 110 }}>
                              <span className="xs muted">{k}</span>
                              <input
                                className="input sm"
                                type={isNum ? 'number' : 'text'}
                                step="any"
                                value={Array.isArray(cur) ? cur.join(', ') : String(cur)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const v: ThresholdValue = isNum ? Number(raw) : Array.isArray(def) ? raw.split(',').map((s) => s.trim()).filter(Boolean) : raw;
                                  setBody(setThreshold(body, r.checkId, k, v));
                                }}
                              />
                            </label>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <label htmlFor="profile-name" className="small muted">
          Profile name
        </label>
        <input id="profile-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="button" className="btn" onClick={() => void setProfile({ ...(profile?.id ? { id: profile.id } : {}), name, body })}>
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
  const [overrides, setOverrides] = useState(readPalette());
  const colours = effectivePalette(scheme, overrides);
  const bg = scheme === 'dark' ? DARK.chartBg : LIGHT.chartBg;
  const savePrefs = async (): Promise<void> => {
    const body: PreferencesBody = { theme: pref, motion };
    try {
      const existing = (await listDefinitions('preferences'))[0];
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
            ? engine.standIn
              ? 'Stand-in engine (synthetic demo; the data engine and checks are being integrated)'
              : `Data engine${engine.checks ? ' + checks' : ''}${engine.rebalance ? ' + rebalancing' : ''} in a Web Worker`
            : 'Starting…'}
        </dd>
      </div>
      <div>
        <dt className="muted">Version</dt>
        <dd style={{ margin: 0 }}>Chartmaker {APP_VERSION}. Uploaded data stays in this browser tab; only definitions are saved.</dd>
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
