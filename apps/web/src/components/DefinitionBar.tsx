/**
 * Toolbar for an undoable document backed by a saved definition: open, new, save (Ctrl+S), save as / duplicate,
 * rename, delete, undo/redo. Used by Dashboards, Reports and Rebalancing scenarios.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import type { DefinitionType } from '@chartmaker/contracts';
import type { UndoableDoc } from '../state/undoableDoc';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import { DefinitionsError, type DefinitionRecord } from '../definitions/types';
import { useCommandShortcuts } from '../shell/shortcuts';
import { useUnsavedWork } from '../state/unsavedWork';
import { toast } from '../state/toastStore';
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
}

/** The toolbar. */
export function DefinitionBar<T, B>({ type, noun, store, newDoc, toBody, fromBody, defaultName }: DefinitionBarProps<T, B>): ReactElement {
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

  const save = async (asName?: string, asCopy = false): Promise<void> => {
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
      toast('success', `${noun[0]!.toUpperCase()}${noun.slice(1)} saved`, `“${rec.name}”, version ${rec.version}.`);
    } catch (e) {
      const msg = e instanceof DefinitionsError && e.isConflict ? 'A newer version was saved elsewhere. Save a copy instead.' : e instanceof Error ? e.message : String(e);
      toast('error', `Could not save the ${noun}`, msg);
    }
  };

  const handlers = useMemo(
    () => ({
      undo: () => store.getState().undo(),
      redo: () => store.getState().redo(),
      save: () => {
        if (store.getState().saved) void save();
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
    <div className="row" role="toolbar" aria-label={`${noun} actions`}>
      <select
        className="select"
        aria-label={`Open a saved ${noun}`}
        value={doc.saved?.id ?? ''}
        onChange={(e) => e.target.value && void open(e.target.value)}
        style={{ minWidth: 180 }}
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
      <IconButton icon="undo" label={doc.undoLabel ? `Undo ${doc.undoLabel}` : 'Undo'} shortcut="Ctrl+Z" disabled={!doc.canUndo} onClick={doc.undo} />
      <IconButton icon="redo" label={doc.redoLabel ? `Redo ${doc.redoLabel}` : 'Redo'} shortcut="Ctrl+Shift+Z" disabled={!doc.canRedo} onClick={doc.redo} />
      <button type="button" className="btn" onClick={() => store.getState().load(newDoc())}>
        <Icon name="plus" size="sm" /> New
      </button>
      <button type="button" className="btn" disabled={!doc.saved} onClick={() => (setName(doc.saved?.name ?? ''), setNameDialog('rename'))}>
        Rename
      </button>
      <button type="button" className="btn" onClick={() => (setName(`${doc.saved?.name ?? defaultName} (copy)`), setNameDialog('copy'))}>
        Duplicate
      </button>
      <button type="button" className="btn" disabled={!doc.saved} onClick={() => setConfirmDelete(true)}>
        Delete
      </button>
      <button type="button" className="btn primary" onClick={handlers.save}>
        <Icon name="save" size="sm" /> Save{doc.dirty ? ' *' : ''}
      </button>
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
                if (!s) return;
                void definitions()
                  .remove(s.id, s.version)
                  .then(() => {
                    store.getState().load(newDoc());
                    touch();
                    toast('success', `${noun[0]!.toUpperCase()}${noun.slice(1)} deleted`);
                  })
                  .catch((e: unknown) => toast('error', 'Could not delete', e instanceof Error ? e.message : String(e)));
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
