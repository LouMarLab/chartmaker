/**
 * Start-up definitions (M4, m8): once the definitions store is connected, the app loads
 *
 * - the **threshold profile** for the automatic check runs: the user's preferred profile (`preferences.checkProfile`),
 *   else the profile marked *team default*, else the built-in workbook defaults. A profile picked in Settings
 *   overrides it for the rest of the session (`profileSource = 'user'`). Checks that already ran with the built-in
 *   defaults re-run once the default profile arrives; uploads made before then wait for it (up to a few seconds);
 * - the user's **preferences** (theme and motion, unless this browser already has an explicit choice);
 * - the **team master and mappings**: the team-default record, else the user's own newest one.
 */
import type { DefinitionRef, PreferencesBody, TeamMasterBody, ThresholdProfileBody } from '@chartmaker/contracts';
import { useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord, DefinitionsClient } from '../definitions/types';
import { useThemeStore } from '../theme/themeStore';
import { setProfileGate, useSession } from './sessionStore';
import { useUnsaved } from './unsavedWork';

let resolveReady: () => void = () => undefined;

const refId = (r: DefinitionRef | undefined): string | undefined => (r && typeof r === 'object' && 'ref' in r ? (r as { ref: string }).ref : undefined);

async function list<T>(client: DefinitionsClient, type: 'checkProfile' | 'preferences' | 'teamMaster', owner?: 'me'): Promise<DefinitionRecord<T>[]> {
  const res = await client.list({ type, includeBody: true, pageSize: 200, sort: '-updatedAt', ...(owner ? { owner } : {}) });
  return res.items as DefinitionRecord<T>[];
}

/** Picks the start-up profile: preferred by the user, else the team default. */
export function pickProfile(profiles: readonly DefinitionRecord<ThresholdProfileBody>[], preferredId?: string): DefinitionRecord<ThresholdProfileBody> | undefined {
  return (preferredId ? profiles.find((p) => p.id === preferredId) : undefined) ?? profiles.find((p) => p.isTeamDefault === true || p.body?.isTeamDefault === true);
}

/** Picks the team master to apply: the team default, else the user's own newest record. */
export function pickTeamMaster(records: readonly DefinitionRecord<TeamMasterBody>[], userId: string | undefined): DefinitionRecord<TeamMasterBody> | undefined {
  return records.find((r) => r.isTeamDefault === true) ?? records.find((r) => userId !== undefined && r.owner === userId);
}

/** Loads profile, preferences and team master from the connected store. Never throws. */
export async function loadStartupDefinitions(client: DefinitionsClient, userId?: string): Promise<void> {
  try {
    const prefs = (await list<PreferencesBody>(client, 'preferences', 'me').catch(() => []))[0]?.body;
    if (prefs) {
      const theme = useThemeStore.getState();
      if (theme.preference === 'system' && prefs.theme !== 'system') theme.setPreference(prefs.theme);
      if (theme.motion === 'system' && prefs.motion && prefs.motion !== 'system') theme.setMotion(prefs.motion);
    }
    const profiles = await list<ThresholdProfileBody>(client, 'checkProfile').catch(() => []);
    const pick = pickProfile(profiles, refId(prefs?.checkProfile));
    const session = useSession.getState();
    if (pick && session.profileSource !== 'user') {
      useSession.setState({ profile: { id: pick.id, name: pick.name, body: pick.body }, profileSource: pick.isTeamDefault || pick.body?.isTeamDefault ? 'team-default' : 'preferences' });
      // Checks that ran before the profile arrived used the built-in defaults: run them again.
      if (session.checks) void useSession.getState().runChecks({ quiet: true });
    }
    resolveReady();
    const masters = await list<TeamMasterBody>(client, 'teamMaster').catch(() => []);
    const master = pickTeamMaster(masters, userId);
    if (master && !useSession.getState().overrides.teams?.length) {
      await useSession.getState().setTeamEdits(master.body.edits);
      for (const o of master.body.projectOverrides ?? []) if (o.isCopy !== undefined) await useSession.getState().setProjectCopy(o.sourceProject, o.isCopy);
      useSession.setState({ teamMasterName: master.name });
      useUnsaved.getState().setDirty('mappings', false);
    }
  } catch {
    // The store is unreachable: built-in defaults stay in effect.
  } finally {
    resolveReady();
  }
}

/** Loads the start-up definitions whenever the definitions store (re)connects. Returns an unsubscribe function. */
export function initStartupDefinitions(): () => void {
  // Check runs wait (briefly) for the start-up profile instead of running with the built-in defaults.
  setProfileGate(new Promise<void>((r) => (resolveReady = r)));
  let last: DefinitionsClient | null = null;
  const run = (): void => {
    const { client, user } = useDefinitions.getState();
    if (!client || client === last) return;
    last = client;
    void loadStartupDefinitions(client, user?.id);
  };
  run();
  return useDefinitions.subscribe(run);
}
