/**
 * Accessible multi-select tree (department → family → team → sub-team, or WBS levels). Each node cycles
 * none → include → exclude → none. Roving focus: ↑/↓ move, → expands / enters, ← collapses / goes to the parent,
 * Space/Enter cycles the node, Home/End jump.
 */
import { useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { fmtInt } from '../lib/format';

/** A tree node. */
export interface TreeNode {
  path: string[];
  label: string;
  count?: number;
  flagged?: 'info' | 'review' | 'high';
  children?: TreeNode[];
  /** Children are loaded on expand (`onExpand`). */
  lazy?: boolean;
}

export type TreeMark = 'include' | 'exclude';

const keyOf = (path: string[]): string => path.join('\u0001');

export interface TreeViewProps {
  label: string;
  nodes: TreeNode[];
  marks: Map<string, TreeMark>;
  onCycle(path: string[]): void;
  onExpand?(node: TreeNode): void;
  search?: string;
}

/** Key of a path in the `marks` map. */
export const treeKey = keyOf;

function matches(n: TreeNode, q: string): boolean {
  return n.label.toLowerCase().includes(q) || (n.children ?? []).some((c) => matches(c, q));
}

/** The tree. */
export function TreeView({ label, nodes, marks, onCycle, onExpand, search = '' }: TreeViewProps): ReactElement {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const ref = useRef<HTMLUListElement>(null);
  const q = search.trim().toLowerCase();

  // Visible nodes in order (for keyboard navigation).
  const visible = useMemo(() => {
    const out: { node: TreeNode; level: number; parent: TreeNode | null }[] = [];
    const walk = (list: TreeNode[], level: number, parent: TreeNode | null): void => {
      for (const n of list) {
        if (q && !matches(n, q)) continue;
        out.push({ node: n, level, parent });
        if ((expanded.has(keyOf(n.path)) || (q && n.children?.length)) && n.children) walk(n.children, level + 1, n);
      }
    };
    walk(nodes, 1, null);
    return out;
  }, [nodes, expanded, q]);

  const currentKey = focusKey && visible.some((v) => keyOf(v.node.path) === focusKey) ? focusKey : visible[0] ? keyOf(visible[0].node.path) : null;

  const focus = (k: string): void => {
    setFocusKey(k);
    requestAnimationFrame(() => {
      const el = ref.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`);
      el?.focus();
    });
  };

  const toggleExpand = (n: TreeNode, open?: boolean): void => {
    const k = keyOf(n.path);
    const next = new Set(expanded);
    const willOpen = open ?? !next.has(k);
    if (willOpen) {
      next.add(k);
      if (n.lazy) onExpand?.(n);
    } else next.delete(k);
    setExpanded(next);
  };

  const onKey = (e: KeyboardEvent<HTMLLIElement>, i: number): void => {
    const item = visible[i];
    if (!item) return;
    const n = item.node;
    const k = keyOf(n.path);
    const hasKids = !!n.children?.length || !!n.lazy;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (visible[i + 1]) focus(keyOf(visible[i + 1]!.node.path));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (visible[i - 1]) focus(keyOf(visible[i - 1]!.node.path));
        break;
      case 'Home':
        e.preventDefault();
        if (visible[0]) focus(keyOf(visible[0].node.path));
        break;
      case 'End':
        e.preventDefault();
        if (visible.length) focus(keyOf(visible[visible.length - 1]!.node.path));
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (hasKids && !expanded.has(k)) toggleExpand(n, true);
        else if (visible[i + 1] && visible[i + 1]!.parent === n) focus(keyOf(visible[i + 1]!.node.path));
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (hasKids && expanded.has(k)) toggleExpand(n, false);
        else if (item.parent) focus(keyOf(item.parent.path));
        break;
      case ' ':
      case 'Enter':
        e.preventDefault();
        onCycle(n.path);
        break;
    }
    e.stopPropagation();
  };

  const render = (list: TreeNode[], level: number): ReactElement[] =>
    list
      .filter((n) => !q || matches(n, q))
      .map((n) => {
        const k = keyOf(n.path);
        const hasKids = !!n.children?.length || !!n.lazy;
        const isOpen = expanded.has(k) || (!!q && !!n.children?.length);
        const mark = marks.get(k);
        const index = visible.findIndex((v) => keyOf(v.node.path) === k);
        return (
          <li
            key={k}
            role="treeitem"
            aria-level={level}
            aria-expanded={hasKids ? isOpen : undefined}
            aria-selected={mark === 'include'}
            data-key={k}
            tabIndex={k === currentKey ? 0 : -1}
            onKeyDown={(e) => onKey(e, index)}
            onFocus={(e) => {
              if (e.target === e.currentTarget) setFocusKey(k);
            }}
          >
            <div className="tree-row" onClick={() => onCycle(n.path)}>
              <span
                className="tree-caret"
                aria-hidden="true"
                onClick={(e) => {
                  e.stopPropagation();
                  if (hasKids) toggleExpand(n);
                }}
              >
                {hasKids ? (isOpen ? '▾' : '▸') : ''}
              </span>
              <span className="facet-box" aria-hidden="true" style={mark === 'exclude' ? { background: 'var(--c-danger)', borderColor: 'var(--c-danger)', color: 'var(--c-accent-text)' } : mark === 'include' ? { background: 'var(--c-accent)', borderColor: 'var(--c-accent)', color: 'var(--c-accent-text)' } : undefined}>
                {mark === 'include' ? '✓' : mark === 'exclude' ? '−' : ''}
              </span>
              <span className="facet-label">{n.label}</span>
              {mark === 'exclude' ? <span className="sr-only">(excluded)</span> : null}
              {n.flagged && n.flagged !== 'info' ? (
                <span className={`dot ${n.flagged}`} title={n.flagged === 'high' ? 'High finding' : 'Review finding'}>
                  <span className="sr-only">{n.flagged === 'high' ? 'High finding' : 'Review finding'}</span>
                </span>
              ) : null}
              {n.count !== undefined ? <span className="facet-count">{fmtInt(n.count)}</span> : null}
            </div>
            {hasKids && isOpen && n.children?.length ? <ul role="group">{render(n.children, level + 1)}</ul> : null}
          </li>
        );
      });

  if (nodes.length === 0) return <p className="xs muted">No values in this dataset.</p>;
  return (
    <ul ref={ref} className="tree" role="tree" aria-label={label} aria-multiselectable="true">
      {render(nodes, 1)}
    </ul>
  );
}
