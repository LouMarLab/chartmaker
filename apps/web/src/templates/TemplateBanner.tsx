/** Banner on Dashboards/Reports when the open document came from a template (not yet saved). */
import type { ReactElement } from 'react';
import { IconButton } from '../components/ui';
import type { TemplateOrigin } from './openStore';

export function TemplateBanner({ origin, onDismiss }: { origin: TemplateOrigin; onDismiss(): void }): ReactElement {
  const remapped = Object.entries(origin.remap);
  return (
    <div className="callout info small row between no-print" role="status">
      <span>
        Opened from the template <strong>{origin.templateName}</strong>
        {origin.name !== origin.templateName ? <> as “{origin.name}”</> : null}. Every chart reads the active data through its semantic fields
        {remapped.length ? <> (remapped: {remapped.map(([a, b]) => `${a} → ${b}`).join(', ')})</> : null}. Save it to keep your changes.
      </span>
      <IconButton icon="x" size="sm" label="Dismiss template note" onClick={onDismiss} />
    </div>
  );
}
