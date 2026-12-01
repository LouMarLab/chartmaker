/** Start-up definitions: team-default threshold profile, preferences and team master (M4, m8). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { PreferencesBody, TeamMasterBody, ThresholdProfileBody } from '@chartmaker/contracts';
import { IdbDefinitionsClient, LOCAL_USER } from '../definitions/idbClient';
import { loadDemo, resetApp } from '../test/helpers';
import { loadStartupDefinitions, pickProfile, pickTeamMaster } from './startup';
import { profileLabel, setProfileGate, useSession, waitForProfile } from './sessionStore';
import { useThemeStore } from '../theme/themeStore';
import { getEngine } from '../integration/engineClient';
import type { DefinitionRecord } from '../definitions/types';

const strict: ThresholdProfileBody = { values: { 'PVA-01': { minRatio: 0.9 } }, isTeamDefault: true };

describe('start-up definitions', () => {
  beforeEach(() => {
    resetApp();
    useThemeStore.setState({ preference: 'system', motion: 'system' });
  });

  it('picks the preferred profile, else the team default; the team master by default, else the own one', () => {
    const rec = (id: string, extra: Partial<DefinitionRecord<ThresholdProfileBody>> = {}): DefinitionRecord<ThresholdProfileBody> =>
      ({ id, type: 'checkProfile', name: id, body: { values: {} }, version: 1, visibility: 'team', ...extra }) as DefinitionRecord<ThresholdProfileBody>;
    const list = [rec('a'), rec('team', { isTeamDefault: true }), rec('mine')];
    expect(pickProfile(list)?.id).toBe('team');
    expect(pickProfile(list, 'mine')?.id).toBe('mine');
    expect(pickProfile(list, 'gone')?.id).toBe('team');
    expect(pickProfile([rec('a')])).toBeUndefined();
    const tm = (id: string, extra: Partial<DefinitionRecord<TeamMasterBody>>): DefinitionRecord<TeamMasterBody> =>
      ({ id, type: 'teamMaster', name: id, body: { edits: [] }, version: 1, visibility: 'team', ...extra }) as DefinitionRecord<TeamMasterBody>;
    expect(pickTeamMaster([tm('colleague', { owner: 'x' }), tm('mine', { owner: 'me' })], 'me')?.id).toBe('mine');
    expect(pickTeamMaster([tm('mine', { owner: 'me' }), tm('team', { isTeamDefault: true })], 'me')?.id).toBe('team');
    expect(pickTeamMaster([tm('colleague', { owner: 'x' })], 'me')).toBeUndefined();
  });

  it('applies the team-default profile to the automatic check run and labels it (M4)', async () => {
    const client = new IdbDefinitionsClient(new IDBFactory());
    const rec = await client.create({ type: 'checkProfile', name: 'Strict team thresholds', body: strict });
    await client.setDefault(rec.id);
    await client.create<PreferencesBody>({ type: 'preferences', name: 'Preferences', body: { theme: 'dark', motion: 'reduce' } });
    const spy = vi.spyOn(getEngine(), 'runChecks');
    await loadDemo(['pva-mini.xlsx']);
    await loadStartupDefinitions(client, LOCAL_USER.id);
    const s = useSession.getState();
    expect(s.profile?.name).toBe('Strict team thresholds');
    expect(s.profileSource).toBe('team-default');
    expect(profileLabel(s.profile, s.profileSource)).toBe('Strict team thresholds (team default)');
    // The checks that ran with the built-in thresholds were re-run with the team profile.
    await vi.waitFor(() => expect(spy.mock.calls.some((c) => (c[0] as ThresholdProfileBody | undefined)?.values['PVA-01'])).toBe(true));
    // Preferences apply when this browser has no explicit choice.
    expect(useThemeStore.getState().preference).toBe('dark');
    expect(useThemeStore.getState().motion).toBe('reduce');
  });

  it('a profile chosen in Settings overrides the team default for the session', async () => {
    const client = new IdbDefinitionsClient(new IDBFactory());
    const rec = await client.create({ type: 'checkProfile', name: 'Team', body: strict });
    await client.setDefault(rec.id);
    await useSession.getState().setProfile({ name: 'Mine', body: { values: {}, isTeamDefault: false } });
    await loadStartupDefinitions(client, LOCAL_USER.id);
    expect(useSession.getState().profile?.name).toBe('Mine');
    expect(useSession.getState().profileSource).toBe('user');
    expect(profileLabel(null, 'built-in')).toBe('Workbook defaults (built-in)');
  });

  it('check runs wait for a loading start-up profile, but not forever', async () => {
    let release: () => void = () => undefined;
    setProfileGate(new Promise<void>((r) => (release = r)));
    let done = false;
    const p = waitForProfile(10_000).then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    release();
    await p;
    expect(done).toBe(true);
    setProfileGate(new Promise<void>(() => undefined));
    await waitForProfile(5);
    setProfileGate(null);
    await waitForProfile();
  });

  it('applies the team master at start-up without marking mappings unsaved (m8)', async () => {
    const client = new IdbDefinitionsClient(new IDBFactory());
    await client.create<TeamMasterBody>({ type: 'teamMaster', name: 'Team master and mappings', body: { edits: [{ code: '612', name: 'Renamed team' }] as TeamMasterBody['edits'] } });
    await loadStartupDefinitions(client, LOCAL_USER.id);
    expect(useSession.getState().overrides.teams).toEqual([{ code: '612', name: 'Renamed team' }]);
    expect(useSession.getState().teamMasterName).toBe('Team master and mappings');
  });
});
