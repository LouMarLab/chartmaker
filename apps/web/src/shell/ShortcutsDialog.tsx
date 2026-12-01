/** Keyboard-shortcut cheat sheet (`?`). */
import type { ReactElement } from 'react';
import { Dialog } from '../components/ui';
import { SHORTCUTS, useShell } from './shortcuts';

export function ShortcutsDialog(): ReactElement {
  const open = useShell((s) => s.shortcutsOpen);
  const setOpen = useShell((s) => s.setShortcutsOpen);
  const groups = ['General', 'Panels', 'Editing', 'Navigation'] as const;
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Keyboard shortcuts" description="Single-key shortcuts work when no text field has focus. On a Mac use ⌘ instead of Ctrl.">
      <div className="grid grid-2">
        {groups.map((g) => (
          <section key={g}>
            <h3 className="section-label">{g}</h3>
            <table className="table">
              <caption className="sr-only">{g} shortcuts</caption>
              <tbody>
                {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                  <tr key={s.keys}>
                    <td className="nowrap">
                      <kbd>{s.keys}</kbd>
                    </td>
                    <td>{s.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        Lists and trees: ↑ ↓ move, Space selects, → ← expand and collapse. Dashboard tiles: arrow keys move, Shift + arrows resize.
      </p>
    </Dialog>
  );
}
