/**
 * Accessible mark list for Canvas output (research D IA-10): a Canvas has no per-mark DOM, so screen readers get a
 * hidden list model of every focusable mark (grouped by series, in scene order) that the DOM glue renders as a
 * visually hidden `<ul>` and keeps in sync with keyboard focus via `aria-activedescendant`.
 *
 * @packageDocumentation
 */
import type { Scene, SceneNode } from '@chartmaker/contracts';
import { escapeXml } from '../render/svg.js';

/** One accessible mark. */
export interface AccessibleMarkItem {
  /** Scene mark id. */
  markId: string;
  /** DOM id of the list item (`<markId>-a11y`). */
  itemId: string;
  label: string;
  role: string;
}

/** A group of marks (one per series, plus the legend). */
export interface AccessibleMarkGroup {
  key: string;
  label: string;
  items: AccessibleMarkItem[];
}

/** The hidden list model. */
export interface AccessibleMarkList {
  title: string;
  summary: string;
  groups: AccessibleMarkGroup[];
}

/** Builds the list model from a scene (focusable, labelled marks only; legend entries in their own group). */
export function accessibleMarkList(scene: Scene): AccessibleMarkList {
  const groups = new Map<string, AccessibleMarkGroup>();
  const seriesLabels = new Map<string, string>();
  const visit = (n: SceneNode, seriesLabel: string | undefined): void => {
    const label = n.kind === 'group' && n.role === 'series' && n.aria?.label ? n.aria.label : seriesLabel;
    if (n.kind === 'group') {
      for (const c of n.children) visit(c, label);
      if (n.role === 'legend-item' && n.aria?.label) add('legend', 'Legend', { markId: n.id, itemId: `${n.id}-a11y`, label: n.aria.label, role: 'button' });
      return;
    }
    if (!n.aria?.focusable || !n.aria.label) return;
    const key = n.datum?.seriesKey ?? 'marks';
    if (label && !seriesLabels.has(key)) seriesLabels.set(key, label);
    add(key, seriesLabels.get(key) ?? key, { markId: n.id, itemId: `${n.id}-a11y`, label: n.aria.label, role: n.role });
  };
  function add(key: string, label: string, item: AccessibleMarkItem): void {
    let g = groups.get(key);
    if (!g) {
      g = { key, label, items: [] };
      groups.set(key, g);
    }
    g.items.push(item);
  }
  visit(scene.root, undefined);
  const ordered = [...groups.values()].sort((a, b) => (a.key === 'legend' ? 1 : 0) - (b.key === 'legend' ? 1 : 0));
  return { title: scene.meta.description.title, summary: scene.meta.description.summary, groups: ordered };
}

/** Renders the list model as HTML (a visually hidden region; items are `role="option"` targets of `aria-activedescendant`). */
export function markListHtml(list: AccessibleMarkList): string {
  const hidden = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';
  const groups = list.groups
    .map(
      (g) =>
        `<li><span>${escapeXml(g.label)}</span><ul role="listbox" aria-label="${escapeXml(g.label)}">${g.items
          .map((i) => `<li role="option" id="${escapeXml(i.itemId)}" data-mark-id="${escapeXml(i.markId)}" aria-selected="false">${escapeXml(i.label)}</li>`)
          .join('')}</ul></li>`,
    )
    .join('');
  return `<div class="chartmaker-a11y" style="${hidden}"><p>${escapeXml(list.summary)}</p><ul aria-label="${escapeXml(list.title || 'Chart marks')}">${groups}</ul></div>`;
}
