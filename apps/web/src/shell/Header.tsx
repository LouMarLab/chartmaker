/** App header: brand, dataset switcher, upload, theme toggle, shortcuts, user menu, and the page navigation. */
import { useEffect, useRef, type ReactElement } from 'react';
import { ROUTES, useRouter } from '../router/router';
import { useThemeStore } from '../theme/themeStore';
import { KIND_LABELS, useCheckScope, useSession } from '../state/sessionStore';
import { roleOf } from '../worker/sources';
import { useDefinitions } from '../definitions/definitionsStore';
import { Icon } from '../components/Icon';
import { IconButton, Menu } from '../components/ui';
import { useShell } from './shortcuts';
import { datasetLabel, datasetTitle } from '../lib/datasetLabel';
import { DefinitionsBanner } from './DefinitionsBanner';

/** Accepted upload types. */
export const UPLOAD_ACCEPT = '.xlsx,.xlsm,.xls,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function DatasetSwitcher(): ReactElement {
  const datasets = useSession((s) => s.datasets);
  const active = useSession((s) => s.activeDatasetId);
  const setActive = useSession((s) => s.setActive);
  const current = datasets.find((d) => d.id === active);
  const scope = useCheckScope();
  // The tag says how the check register uses each dataset (the same scope the Checks page lists).
  const tag = (id: string): string =>
    scope.current.some((d) => d.id === id) ? ' (checked)' : scope.previous.some((d) => d.id === id) ? ' (previous – compared)' : scope.duplicateOf[id] ? ' (duplicate)' : '';
  return (
    <div className="row" style={{ gap: 6 }}>
      <label htmlFor="dataset-switcher" className="small muted">
        Dataset
      </label>
      <select id="dataset-switcher" className="select sm" value={active ?? ''} onChange={(e) => void setActive(e.target.value)} disabled={datasets.length === 0} style={{ maxWidth: 320 }} title={current ? datasetTitle(current, KIND_LABELS) : undefined}>
        {datasets.length === 0 ? <option value="">No data loaded</option> : null}
        {(['pva', 'p6'] as const).map((role) => {
          const list = datasets.filter((d) => roleOf(d.kind) === role);
          if (!list.length) return null;
          return (
            <optgroup key={role} label={role === 'pva' ? 'Planned vs Actual / PSR' : 'P6 / rebalancing'}>
              {list.map((d) => (
                <option key={d.id} value={d.id} title={datasetTitle(d, KIND_LABELS)}>
                  {datasetLabel(d, datasets)}
                  {tag(d.id)}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
    </div>
  );
}

/** Hidden file input + button; also opened by the `u` shortcut. */
export function UploadButton({ label = 'Upload', primary = true }: { label?: string; primary?: boolean }): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const upload = useSession((s) => s.uploadFiles);
  const loading = useSession((s) => s.loading);
  const requested = useShell((s) => s.uploadRequested);
  const first = useRef(requested);
  useEffect(() => {
    if (requested !== first.current) input.current?.click();
  }, [requested]);
  return (
    <>
      <button type="button" className={`btn${primary ? ' primary' : ''}`} onClick={() => input.current?.click()} disabled={loading} aria-keyshortcuts="u">
        {loading ? <span className="spinner" aria-hidden="true" /> : <Icon name="upload" size="sm" />}
        {loading ? 'Reading…' : label}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={UPLOAD_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void upload(files);
        }}
      />
    </>
  );
}

function ThemeToggle(): ReactElement {
  const scheme = useThemeStore((s) => s.scheme);
  const toggle = useThemeStore((s) => s.toggle);
  const next = scheme === 'dark' ? 'light' : 'dark';
  return <IconButton icon={scheme === 'dark' ? 'sun' : 'moon'} label={`Switch to ${next} theme`} shortcut="t" onClick={toggle} data-testid="theme-toggle" />;
}

function UserMenu(): ReactElement {
  const user = useDefinitions((s) => s.user);
  const client = useDefinitions((s) => s.client);
  const reason = useDefinitions((s) => s.reason);
  const navigate = useRouter((s) => s.navigate);
  const initials = (user?.displayName ?? '?')
    .replace(/\(.*?\)/g, '')
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <Menu
      label="User menu"
      trigger={
        <button type="button" className="btn ghost">
          <span className="sr-only">User menu: </span>
          <span className="brand-mark" style={{ width: 24, height: 24, borderRadius: '50%', fontSize: 11 }} aria-hidden="true">
            {initials}
          </span>
          <span className="small" style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {user?.displayName ?? 'Connecting…'}
          </span>
          <Icon name="chevronDown" size="sm" />
        </button>
      }
      items={[
        { heading: user ? `${user.displayName}${user.isTeamAdmin ? ' · team admin' : ''}` : 'Connecting…' },
        { heading: client?.mode === 'local' ? `Definitions saved in this browser${reason ? ' (server unreachable)' : ''}` : 'Definitions saved on the server' },
        'separator',
        { label: 'Settings', icon: 'settings', onSelect: () => navigate('/settings') },
        { label: 'Help', icon: 'help', onSelect: () => navigate('/help') },
        { label: 'Keyboard shortcuts', icon: 'keyboard', shortcut: '?', onSelect: () => useShell.getState().setShortcutsOpen(true) },
      ]}
    />
  );
}

/** The header. */
export function Header(): ReactElement {
  const path = useRouter((s) => s.path);
  const params = useRouter((s) => s.params);
  const setShortcutsOpen = useShell((s) => s.setShortcutsOpen);
  // Keep the filter state (`f`) and dataset when moving between pages.
  const carry = new URLSearchParams();
  if (params.f) carry.set('f', params.f);
  const qs = carry.toString();
  return (
    <header className="app-header">
      <div className="header-top">
        <a className="brand" href={`#/${qs ? `?${qs}` : ''}`}>
          <span className="brand-mark" aria-hidden="true">
            Cm
          </span>
          Chartmaker
        </a>
        <div className="header-spacer" />
        <div className="header-actions">
          <DatasetSwitcher />
          <UploadButton />
          <ThemeToggle />
          <IconButton icon="keyboard" label="Keyboard shortcuts" shortcut="?" onClick={() => setShortcutsOpen(true)} />
          <UserMenu />
        </div>
      </div>
      <nav className="main-nav" aria-label="Pages">
        {ROUTES.map((r) => (
          <a key={r.path} href={`#${r.path}${qs ? `?${qs}` : ''}`} aria-current={path === r.path ? 'page' : undefined}>
            {r.label}
          </a>
        ))}
      </nav>
      <DefinitionsBanner />
    </header>
  );
}
