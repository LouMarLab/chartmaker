/**
 * Toolbar for an undoable document backed by a saved definition: open, new, save (Ctrl+S), save as / duplicate,
 * rename, delete, undo/redo. Used by Dashboards, Reports and Rebalancing scenarios.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import type { DefinitionType } from '@chartmaker/contracts';
import type { UndoableDoc } from '../state/undoableDoc';
import { definitions, isServerUnavailable, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import { DefinitionsError, type DefinitionRecord } from '../definitions/types';
import { useCommandShortcuts } from '../shell/shortcuts';
import { useUnsavedWork } from '../state/unsavedWork';
import { toast, useToasts } from '../state/toastStore';
import { Dialog, IconButton } from './ui';
import { Icon } from './Icon';
import { useRouter } from '../router/router';

export interface DefinitionBarProps<T, B> {
  type: DefinitionType;
  noun: string;
  store: UseBoundStore<StoreApi<UndoableDoc<T>>>;
  newDoc(): T;
  toBody(doc: T): B;
  fromBody(body: B): T;
  /** Default name for new saves. */
  defaultName: string;
  /**
   * When set, the document cannot be saved (Save, Duplicate and Rename are disabled, Ctrl+S explains why) and this
   * reason is shown next to the toolbar, e.g. "Out of range – 1 lever value outside the allowed range".
   */
  saveBlocked?: string | null;
}

/** The toolbar. */
export function DefinitionBar<T, B>({ type, noun, store, newDoc, toBody, fromBody, defaultName, saveBlocked = null }: DefinitionBarProps<T, B>): ReactElement {
  const doc = store();
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const touch = useDefinitions((s) => s.touch);
  const params = useRouter((s) => s.params);
  const setParams = useRouter((s) => s.setParams);
  const [items, setItems] = useState<DefinitionRecord[]>([]);
  const [nameDialog, setNameDialog] = useState<null | 'save' | 'rename' | 'copy'>(null);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useUnsavedWork(type, doc.dirty);
  const Noun = `${noun[0]!.toUpperCase()}${noun.slice(1)}`;

  useEffect(() => {
    let cancel = false;
    void listDefinitions(type)
      .then((d) => !cancel && setItems(d))
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [client, revision, type]);

  const open = async (id: string): Promise<void> => {
    try {
      const rec = await definitions().get<B>(id);
      store.getState().load(fromBody(rec.body), { id: rec.id, version: rec.version, name: rec.name });
    } catch (e) {
      toast('error', `Could not open the ${noun}`, e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    if (params.open && client) {
      const id = params.open;
      setParams({ open: undefined });
      void open(id);
    }
  }, [params.open, client]);

  const blockedRef = useRef(saveBlocked);
  blockedRef.current = saveBlocked;
  const save = async (asName?: string, asCopy = false): Promise<void> => {
    if (blockedRef.current) {
      toast('error', `Cannot save the ${noun}`, blockedRef.current);
      return;
    }
    const st = store.getState();
    try {
      const c = definitions();
      const body = toBody(st.doc);
      const rec =
        st.saved && !asCopy
          ? await c.update(st.saved.id, { type, name: asName ?? st.saved.name, body }, st.saved.version)
          : await c.create({ type, name: asName ?? defaultName, body });
      st.markSaved({ id: rec.id, version: rec.version, name: rec.name });
      touch();
      const { client: c2, reason } = useDefinitions.getState();
      // In local mode say where it went, so "saved" is not read as "saved for the team" (backend down).
      const where = c2?.mode === 'local' ? (reason ? ' Saved locally in this browser – the server is unavailable.' : ' Saved in this browser.') : '';
      toast('success', `${Noun} saved`, `“${rec.name}”, version ${rec.version}.${where}`);
    } catch (e) {
      if (isServerUnavailable(e)) {
        // Never a silent loss: the document stays open and marked unsaved, with a Retry.
        useToasts.getState().push({
          kind: 'error',
          title: `Could not save the ${noun} – server unavailable`,
          body: 'Nothing was saved; your changes are still open here. Retry when the server is back.',
          action: { label: 'Retry', run: () => void save(asName, asCopy) },
        });
        return;
      }
      const msg = e instanceof DefinitionsError && e.isConflict ? 'A newer version was saved elsewhere. Save a copy instead.' : e instanceof Error ? e.message : String(e);
      toast('error', `Could not save the ${noun}`, msg);
    }
  };

  const remove = (s: { id: string; version: number }): void => {
    void definitions()
      .remove(s.id, s.version)
      .then(() => {
        store.getState().load(newDoc());
        touch();
        toast('success', `${Noun} deleted`);
      })
      .catch((e: unknown) =>
        isServerUnavailable(e)
          ? useToasts.getState().push({
              kind: 'error',
              title: `Could not delete the ${noun} – server unavailable`,
              body: 'Nothing was deleted. Retry when the server is back.',
              action: { label: 'Retry', run: () => remove(s) },
            })
          : toast('error', 'Could not delete', e instanceof Error ? e.message : String(e)),
      );
  };

  const handlers = useMemo(
    () => ({
      undo: () => store.getState().undo(),
      redo: () => store.getState().redo(),
      save: () => {
        if (blockedRef.current) toast('error', `Cannot save the ${noun}`, blockedRef.current);
        else if (store.getState().saved) void save();
        else {
          setName(defaultName);
          setNameDialog('save');
        }
      },
    }),
    [store, defaultName],
  );
  useCommandShortcuts(handlers);

  const submitName = async (): Promise<void> => {
    const n = name.trim();
    if (!n) return;
    const st = store.getState();
    if (nameDialog === 'save') await save(n);
    else if (nameDialog === 'copy') await save(n, true);
    else if (nameDialog === 'rename' && st.saved) await save(n);
    setNameDialog(null);
  };

  return (
    // A fixed layout (CM-26): the picker has a fixed width, Save sits next to it and keeps its width when the
    // document becomes dirty, and Delete is last, away from Save, so nothing moves under the pointer after a save.
    <div className="row definition-bar" role="toolbar" aria-label={`${noun} actions`}>
      <select
        className="select"
        aria-label={`Open a saved ${noun}`}
        value={doc.saved?.id ?? ''}
        onChange={(e) => e.target.value && void open(e.target.value)}
        style={{ width: 200 }}
        title={doc.saved ? doc.saved.name : `Unsaved ${noun}`}
      >
        <option value="">{doc.saved ? doc.saved.name : `Unsaved ${noun}`}</option>
        {items
          .filter((i) => i.id !== doc.saved?.id)
          .map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
      </select>
      <button
        type="button"
        className="btn primary"
        onClick={handlers.save}
        aria-label={doc.dirty ? 'Save (unsaved changes)' : 'Save'}
        disabled={!!saveBlocked}
        title={saveBlocked ? `Cannot save: ${saveBlocked}` : undefined}
        aria-describedby={saveBlocked ? `${type}-save-blocked` : undefined}
      >
        <Icon name="save" size="sm" /> Save
        <span aria-hidden="true" className="dirty-mark" style={{ visibility: doc.dirty ? 'visible' : 'hidden' }}>
          *
        </span>
      </button>
      <IconButton icon="undo" label={doc.undoLabel ? `Undo ${doc.undoLabel}` : 'Undo'} shortcut="Ctrl+Z" disabled={!doc.canUndo} onClick={doc.undo} />
      <IconButton icon="redo" label={doc.redoLabel ? `Redo ${doc.redoLabel}` : 'Redo'} shortcut="Ctrl+Shift+Z" disabled={!doc.canRedo} onClick={doc.redo} />
      <button type="button" className="btn" onClick={() => store.getState().load(newDoc())}>
        <Icon name="plus" size="sm" /> New
      </button>
      <button type="button" className="btn" disabled={!!saveBlocked} title={saveBlocked ? `Cannot save: ${saveBlocked}` : undefined} onClick={() => (setName(`${doc.saved?.name ?? defaultName} (copy)`), setNameDialog('copy'))}>
        Duplicate
      </button>
      <button type="button" className="btn" disabled={!doc.saved || !!saveBlocked} title={saveBlocked && doc.saved ? `Cannot save: ${saveBlocked}` : undefined} onClick={() => (setName(doc.saved?.name ?? ''), setNameDialog('rename'))}>
        Rename
      </button>
      <button type="button" className="btn definition-delete" disabled={!doc.saved} onClick={() => setConfirmDelete(true)}>
        Delete
      </button>
      {saveBlocked ? (
        <span className="xs definition-save-blocked" id={`${type}-save-blocked`} role="status" data-testid="save-blocked">
          Save is off: {saveBlocked}
        </span>
      ) : null}
      <Dialog
        open={nameDialog !== null}
        onOpenChange={(o) => !o && setNameDialog(null)}
        size="narrow"
        title={nameDialog === 'rename' ? `Rename ${noun}` : nameDialog === 'copy' ? `Duplicate ${noun}` : `Save ${noun}`}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setNameDialog(null)}>
              Cancel
            </button>
            <button type="button" className="btn primary" onClick={() => void submitName()} disabled={!name.trim()}>
              {nameDialog === 'rename' ? 'Rename' : 'Save'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor={`${type}-name`}>Name</label>
          <input id={`${type}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submitName()} />
        </div>
      </Dialog>
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        size="narrow"
        title={`Delete ${noun}?`}
        description={`“${doc.saved?.name ?? ''}” will be removed (the server keeps its version history).`}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                const s = store.getState().saved;
                setConfirmDelete(false);
                if (s) remove(s);
              }}
            >
              Delete
            </button>
          </>
        }
      />
    </div>
  );
}
