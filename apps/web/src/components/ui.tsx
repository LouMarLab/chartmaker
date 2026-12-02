/**
 * Small accessible UI primitives built on Radix (dialog, menu, tabs, slider, tooltip) and plain elements.
 */
import * as RDialog from '@radix-ui/react-dialog';
import * as RMenu from '@radix-ui/react-dropdown-menu';
import * as RPopover from '@radix-ui/react-popover';
import * as RSlider from '@radix-ui/react-slider';
import * as RTabs from '@radix-ui/react-tabs';
import * as RTooltip from '@radix-ui/react-tooltip';
import { forwardRef, useId, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

// ── Icon button with tooltip ─────────────────────────────────────────────────────────────────

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Accessible name, also shown as the tooltip. */
  label: string;
  /** Keyboard shortcut hint shown in the tooltip. */
  shortcut?: string;
  size?: 'sm' | 'md';
}

/** Icon-only button with an accessible name and a tooltip. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, shortcut, size = 'md', className, ...rest },
  ref,
) {
  return (
    <RTooltip.Root delayDuration={400}>
      <RTooltip.Trigger asChild>
        <button ref={ref} type="button" aria-label={label} className={`icon-btn${size === 'sm' ? ' sm' : ''}${className ? ` ${className}` : ''}`} {...rest}>
          <Icon name={icon} size={size === 'sm' ? 'sm' : 'md'} />
        </button>
      </RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content className="tooltip-content" sideOffset={6}>
          {label}
          {shortcut ? (
            <>
              {' '}
              <kbd>{shortcut}</kbd>
            </>
          ) : null}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
});

/** Wraps the app so tooltips share one provider. */
export function TooltipProvider({ children }: { children: ReactNode }): ReactElement {
  return <RTooltip.Provider>{children}</RTooltip.Provider>;
}

// ── Dialog ───────────────────────────────────────────────────────────────────────────────────

export interface DialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'narrow' | 'normal' | 'wide';
}

/** Modal dialog (focus trapped, Escape closes, labelled by its title). */
export function Dialog({ open, onOpenChange, title, description, children, footer, size = 'normal' }: DialogProps): ReactElement {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content className={`dialog-content${size === 'normal' ? '' : ` ${size}`}`}>
          <RDialog.Title className="dialog-title">{title}</RDialog.Title>
          {description ? (
            <RDialog.Description className="dialog-desc">{description}</RDialog.Description>
          ) : (
            <RDialog.Description className="sr-only">{title}</RDialog.Description>
          )}
          {children}
          {footer ? <div className="dialog-footer">{footer}</div> : null}
          <RDialog.Close asChild>
            <button type="button" className="icon-btn dialog-close" aria-label="Close">
              <Icon name="x" />
            </button>
          </RDialog.Close>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

// ── Menu ─────────────────────────────────────────────────────────────────────────────────────

export interface MenuItem {
  label: string;
  onSelect(): void;
  disabled?: boolean;
  icon?: IconName;
  shortcut?: string;
}

/** Dropdown menu (arrow-key navigation, typeahead). */
export function Menu({ trigger, items, label, align = 'end' }: { trigger: ReactElement; items: (MenuItem | 'separator' | { heading: string })[]; label?: string; align?: 'start' | 'end' }): ReactElement {
  return (
    // Non-modal: a modal menu hides the rest of the page with aria-hidden while focusable elements stay in it
    // (axe aria-hidden-focus). Focus still moves into the menu, arrow keys/typeahead work and Escape returns focus.
    <RMenu.Root modal={false}>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content className="menu-content" align={align} sideOffset={6} aria-label={label}>
          {items.map((it, i) =>
            it === 'separator' ? (
              <RMenu.Separator key={i} className="menu-sep" />
            ) : 'heading' in it ? (
              <RMenu.Label key={i} className="menu-label">
                {it.heading}
              </RMenu.Label>
            ) : (
              <RMenu.Item key={i} className="menu-item" disabled={it.disabled} onSelect={it.onSelect}>
                {it.icon ? <Icon name={it.icon} size="sm" /> : null}
                <span style={{ flex: 1 }}>{it.label}</span>
                {it.shortcut ? <kbd>{it.shortcut}</kbd> : null}
              </RMenu.Item>
            ),
          )}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

// ── Popover ──────────────────────────────────────────────────────────────────────────────────

/** Non-modal popover anchored to a trigger. */
export function Popover({ trigger, children, label }: { trigger: ReactElement; children: ReactNode; label: string }): ReactElement {
  return (
    <RPopover.Root>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content className="popover-content" sideOffset={6} aria-label={label}>
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

// ── Tabs ─────────────────────────────────────────────────────────────────────────────────────

/** Tabs (roving focus between triggers, arrow keys). */
export function Tabs({ tabs, value, onValueChange, label }: { tabs: { value: string; label: string; content: ReactNode }[]; value?: string; onValueChange?(v: string): void; label: string }): ReactElement {
  const rootProps = value !== undefined ? { value, onValueChange } : { defaultValue: tabs[0]?.value };
  return (
    <RTabs.Root {...rootProps}>
      <RTabs.List className="tabs-list" aria-label={label}>
        {tabs.map((t) => (
          <RTabs.Trigger key={t.value} value={t.value} className="tabs-trigger">
            {t.label}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {tabs.map((t) => (
        <RTabs.Content key={t.value} value={t.value}>
          {t.content}
        </RTabs.Content>
      ))}
    </RTabs.Root>
  );
}

// ── Slider ───────────────────────────────────────────────────────────────────────────────────

/** Labelled slider with one or two thumbs. */
export function Slider({ label, value, min, max, step, onValueChange, format }: { label: string; value: number[]; min: number; max: number; step: number; onValueChange(v: number[]): void; format?: (v: number) => string }): ReactElement {
  return (
    <RSlider.Root className="slider-root" value={value} min={min} max={max} step={step} onValueChange={onValueChange} aria-label={label}>
      <RSlider.Track className="slider-track">
        <RSlider.Range className="slider-range" />
      </RSlider.Track>
      {value.map((v, i) => (
        <RSlider.Thumb key={i} className="slider-thumb" aria-label={value.length > 1 ? `${label} ${i === 0 ? 'from' : 'to'}` : label} aria-valuetext={format ? format(v) : undefined} />
      ))}
    </RSlider.Root>
  );
}

// ── Misc ─────────────────────────────────────────────────────────────────────────────────────

/** Loading placeholder. */
export function Skeleton({ width = '100%', height = 14, count = 1 }: { width?: string | number; height?: number; count?: number }): ReactElement {
  return (
    <div className="stack" aria-hidden="true" style={{ gap: 8 }}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton" style={{ width, height }} />
      ))}
    </div>
  );
}

/** Empty state with an optional action. */
export function EmptyState({ icon = 'info', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }): ReactElement {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      {children ? <div>{children}</div> : null}
      {action}
    </div>
  );
}

/** Segmented control (single choice), exposed as a radio group. */
export function Segmented<T extends string>({ label, value, options, onChange, hideLabel = true }: { label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void; hideLabel?: boolean }): ReactElement {
  const id = useId();
  return (
    <div className="row" style={{ gap: 6 }}>
      <span id={id} className={hideLabel ? 'sr-only' : 'small muted'}>
        {label}
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby={id}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            tabIndex={o.value === value ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const i = options.findIndex((x) => x.value === value);
              const n = options[(i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length];
              if (n) {
                onChange(n.value);
                const group = e.currentTarget.parentElement;
                requestAnimationFrame(() => (group?.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus());
              }
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Labelled form field wrapper. */
export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }): ReactElement {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

/** Severity badge. */
export function SeverityBadge({ severity }: { severity: 'info' | 'review' | 'high' | 'ok' }): ReactElement {
  const label = severity === 'high' ? 'High' : severity === 'review' ? 'Review' : severity === 'info' ? 'Info' : 'OK';
  return <span className={`badge ${severity}`}>{label}</span>;
}

/** The plain reason a check did not run (`notRunReason`, else from its summary), or `''`. */
export function notRunReasonOf(result: { notRunReason?: string; summary?: string }): string {
  return result.notRunReason ?? result.summary?.replace(/^Not enough data:\s*/i, '').replace(/\.$/, '') ?? '';
}

/**
 * Status of one check result: "Not run" (grey, with the reason) for `not-enough-data`, "Error" for `error`, else the
 * severity (OK only when the check ran and found nothing). Never shows a not-run check as OK (QA CM-03).
 */
export function CheckStatusBadge({ result }: { result: { status: string; severity: 'info' | 'review' | 'high' | 'ok'; notRunReason?: string; summary?: string; error?: string } }): ReactElement {
  if (result.status === 'not-enough-data') {
    const reason = notRunReasonOf(result);
    return (
      <span className="badge neutral" title={reason ? `Not run: ${reason}` : 'Not run'}>
        Not run
      </span>
    );
  }
  if (result.status === 'error')
    return (
      <span className="badge high" title={result.error}>
        Error
      </span>
    );
  return <SeverityBadge severity={result.severity} />;
}

/** Page size of paged tables (register, Show me tables). */
export const PAGE_SIZE = 100;

/**
 * Page control for a long table: "Rows 101–200 of 4,412" with first / previous / next / last buttons. Shows the row
 * count alone when everything fits on one page.
 */
export function Pager({ page, total, pageSize = PAGE_SIZE, onPage, label = 'rows' }: { page: number; total: number; pageSize?: number; onPage(page: number): void; label?: string }): ReactElement {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const p = Math.min(Math.max(0, page), pages - 1);
  const from = total === 0 ? 0 : p * pageSize + 1;
  const to = Math.min(total, (p + 1) * pageSize);
  const fmt = (n: number): string => n.toLocaleString('en-US');
  return (
    <nav className="pager row small" aria-label={`Pages of ${label}`}>
      <span className="muted" role="status">
        {pages > 1 ? `${label.charAt(0).toUpperCase()}${label.slice(1)} ${fmt(from)}–${fmt(to)} of ${fmt(total)}` : `${fmt(total)} ${label}`}
      </span>
      {pages > 1 ? (
        <span className="row" style={{ gap: 4 }}>
          <button type="button" className="btn sm ghost" onClick={() => onPage(0)} disabled={p === 0} aria-label="First page">
            «
          </button>
          <button type="button" className="btn sm" onClick={() => onPage(p - 1)} disabled={p === 0}>
            Previous
          </button>
          <span className="muted">
            Page {fmt(p + 1)} of {fmt(pages)}
          </span>
          <button type="button" className="btn sm" onClick={() => onPage(p + 1)} disabled={p >= pages - 1}>
            Next
          </button>
          <button type="button" className="btn sm ghost" onClick={() => onPage(pages - 1)} disabled={p >= pages - 1} aria-label="Last page">
            »
          </button>
        </span>
      ) : null}
    </nav>
  );
}
