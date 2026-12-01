/** Toast stack, announced politely through a live region. */
import { useEffect, type ReactElement } from 'react';
import { useToasts, type Toast } from '../state/toastStore';
import { Icon } from '../components/Icon';

function ToastItem({ t }: { t: Toast }): ReactElement {
  const dismiss = useToasts((s) => s.dismiss);
  useEffect(() => {
    if (!t.timeoutMs) return;
    const h = setTimeout(() => dismiss(t.id), t.timeoutMs);
    return () => clearTimeout(h);
  }, [t, dismiss]);
  return (
    <div className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
      <Icon name={t.kind === 'error' || t.kind === 'warning' ? 'alert' : t.kind === 'success' ? 'check' : 'info'} />
      <div className="toast-body">
        <div className="toast-title">{t.title}</div>
        {t.body ? <div className="muted">{t.body}</div> : null}
        {t.action ? (
          <button
            type="button"
            className="btn sm"
            style={{ marginTop: 6 }}
            onClick={() => {
              t.action!.run();
              dismiss(t.id);
            }}
          >
            {t.action.label}
          </button>
        ) : null}
      </div>
      <button type="button" className="icon-btn sm" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
        <Icon name="x" size="sm" />
      </button>
    </div>
  );
}

/** The toaster. */
export function Toaster(): ReactElement {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="toaster" aria-live="polite" aria-label="Notifications" role="region">
      {toasts.map((t) => (
        <ToastItem key={t.id} t={t} />
      ))}
    </div>
  );
}
