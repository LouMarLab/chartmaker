/**
 * "Definitions server unavailable" banner (QA §4 backend down): shown while saves to the server fail because it is
 * not answering, so a failed save, rename or delete is never a silent loss. Open work stays in this tab.
 */
import { useState, type ReactElement } from 'react';
import { useDefinitions } from '../definitions/definitionsStore';
import { Icon } from '../components/Icon';

/** The banner (renders nothing while the server answers, or in local mode). */
export function DefinitionsBanner(): ReactElement | null {
  const unavailable = useDefinitions((s) => s.unavailable);
  const retry = useDefinitions((s) => s.retryServer);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!unavailable) return null;
  return (
    <div className="callout warning server-banner" role="alert" data-testid="server-banner">
      <Icon name="alert" size="sm" />
      <span className="grow">
        <strong>Definitions server unavailable.</strong> Saving, renaming and deleting charts, dashboards, reports and scenarios will fail until it is back – your
        open work stays in this tab, unsaved. {failed ? 'Still not answering.' : ''}
      </span>
      <button
        type="button"
        className="btn sm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void retry().then((ok) => {
            setBusy(false);
            setFailed(!ok);
          });
        }}
      >
        {busy ? 'Checking…' : 'Retry connection'}
      </button>
    </div>
  );
}
