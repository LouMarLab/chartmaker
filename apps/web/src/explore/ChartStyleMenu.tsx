/**
 * Explore's "Chart style" menu (CU-35): save the current chart's formatting as a named style and apply a saved
 * style to the chart. Styles are `style` definitions stored with the other saved definitions (configuration only;
 * {@link styleBodyOf} removes every data binding). When the definitions server is down, saving and loading fail
 * with an error toast and a Retry, like every other definition (no silent local fallback).
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { StyleDefinitionBody } from '@chartmaker/contracts';
import { useBuilder } from './builderStore';
import { applyChartStyle, styleBodyOf } from './chartStyle';
import { definitions, isServerUnavailable, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { toast, useToasts } from '../state/toastStore';
import { Dialog, Menu, type MenuItem } from '../components/ui';
import { Icon } from '../components/Icon';

/** Saves a style definition; a server outage gets an error toast with Retry. Resolves true when saved. */
export async function saveChartStyle(name: string, body: StyleDefinitionBody): Promise<boolean> {
  try {
    const rec = await definitions().create({ type: 'style', name, body });
    useDefinitions.getState().touch();
    toast('success', 'Chart style saved', `“${rec.name}” is listed under Chart style → Apply.`);
    return true;
  } catch (e) {
    if (isServerUnavailable(e)) {
      useToasts.getState().push({
        kind: 'error',
        title: 'Could not save the chart style – server unavailable',
        body: 'Nothing was saved. Retry when the server is back.',
        action: { label: 'Retry', run: () => void saveChartStyle(name, body) },
      });
      return false;
    }
    toast('error', 'Could not save the chart style', e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** The saved chart styles (refreshed after every save); `error` when the list could not be loaded. */
function useChartStyles(): { styles: DefinitionRecord<StyleDefinitionBody>[] | null; error: string | null; reload(): void } {
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const [styles, setStyles] = useState<DefinitionRecord<StyleDefinitionBody>[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!client) return;
    let cancel = false;
    listDefinitions('style')
      .then((list) => {
        if (cancel) return;
        setStyles(list as DefinitionRecord<StyleDefinitionBody>[]);
        setError(null);
      })
      .catch((e: unknown) => !cancel && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancel = true;
    };
  }, [client, revision, tick]);
  return { styles, error, reload: () => setTick((t) => t + 1) };
}

/** The Chart style menu and its Save dialog. */
export function ChartStyleMenu(): ReactElement {
  const { styles, error, reload } = useChartStyles();
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState('');
  const apply = (rec: DefinitionRecord<StyleDefinitionBody>): void => {
    useBuilder.getState().apply(`Apply chart style “${rec.name}”`, (s) => applyChartStyle(s, rec.body));
    toast('info', `Applied “${rec.name}”`, 'Undo restores the previous formatting.');
  };
  const items: (MenuItem | 'separator' | { heading: string })[] = [
    {
      label: 'Save as chart style…',
      icon: 'save',
      onSelect: () => {
        setName('');
        setSaveOpen(true);
      },
    },
    'separator',
    { heading: 'Apply chart style' },
    ...(error
      ? [
          {
            label: 'Could not load the styles – Retry',
            onSelect: () => {
              toast('info', 'Loading the chart styles again…');
              reload();
            },
          },
        ]
      : styles === null
        ? [{ label: 'Loading…', disabled: true, onSelect: () => undefined }]
        : styles.length === 0
          ? [{ label: 'No saved chart styles yet', disabled: true, onSelect: () => undefined }]
          : styles.map((rec) => ({ label: rec.name, onSelect: () => apply(rec) }))),
  ];
  const save = async (): Promise<void> => {
    const ok = await saveChartStyle(name.trim(), styleBodyOf(useBuilder.getState().spec));
    if (ok) setSaveOpen(false);
  };
  return (
    <>
      <Menu
        label="Chart style"
        trigger={
          <button type="button" className="btn">
            <Icon name="brush" size="sm" /> Chart style
          </button>
        }
        items={items}
      />
      <Dialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        size="narrow"
        title="Save as chart style"
        description="Saves the formatting only – colours, fonts, axis, legend, label and series formats – without fields, titles' text, filters or data. Apply it to any chart from Chart style."
        footer={
          <>
            <button type="button" className="btn" onClick={() => setSaveOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn primary" onClick={() => void save()} disabled={!name.trim()}>
              Save
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="style-name">Name</label>
          <input id="style-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      </Dialog>
    </>
  );
}
