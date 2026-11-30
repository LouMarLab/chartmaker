import { beforeEach, describe, expect, it } from 'vitest';
import { CommandStack, snapshotCommand } from './commandStack';
import { builderStack, useBuilder } from '../explore/builderStore';
import { emptySpec, addToWell } from '../explore/model';
import { toChartSpec } from '../explore/chartSpec';
import { createUndoableDoc } from './undoableDoc';

describe('CommandStack', () => {
  it('undoes and redoes in order and clears redo on a new command', () => {
    const st = new CommandStack<number>();
    let v = 0;
    v = st.execute(v, snapshotCommand('+1', (x) => x + 1));
    v = st.execute(v, snapshotCommand('×10', (x) => x * 10));
    expect(v).toBe(10);
    expect(st.undoLabel).toBe('×10');
    v = st.undo(v);
    expect(v).toBe(1);
    v = st.undo(v);
    expect(v).toBe(0);
    expect(st.canUndo).toBe(false);
    v = st.redo(v);
    expect(v).toBe(1);
    expect(st.redoLabel).toBe('×10');
    v = st.execute(v, snapshotCommand('+5', (x) => x + 5));
    expect(st.canRedo).toBe(false);
    expect(v).toBe(6);
  });

  it('merges commands with the same key inside the window into one step', () => {
    let now = 0;
    const st = new CommandStack<string>(100, 500, () => now);
    let s = '';
    for (const ch of 'abc') {
      now += 100;
      s = st.execute(s, snapshotCommand('type', (x) => x + ch, 'title'));
    }
    expect(s).toBe('abc');
    s = st.undo(s);
    expect(s).toBe('');
    s = st.redo(s);
    expect(s).toBe('abc');
    now += 10_000;
    s = st.execute(s, snapshotCommand('type', (x) => x + 'd', 'title'));
    s = st.undo(s);
    expect(s).toBe('abc');
  });

  it('respects the depth limit', () => {
    const st = new CommandStack<number>(3);
    let v = 0;
    for (let i = 0; i < 5; i++) v = st.execute(v, snapshotCommand('inc', (x) => x + 1));
    for (let i = 0; i < 5; i++) v = st.undo(v);
    expect(v).toBe(2);
  });
});

describe('chart builder undo/redo', () => {
  beforeEach(() => {
    useBuilder.getState().load(emptySpec());
  });

  it('every builder change is undoable, and copy/paste style is one step', () => {
    const b = useBuilder.getState();
    b.apply('Add x', (s) => addToWell(s, 'x', 'isoWeek'));
    b.apply('Add y', (s) => addToWell(s, 'y', 'planned'));
    b.apply('Type', (s) => ({ ...s, chartType: 'line' }));
    expect(useBuilder.getState().spec.chartType).toBe('line');
    useBuilder.getState().undo();
    expect(useBuilder.getState().spec.chartType).toBe('column');
    useBuilder.getState().undo();
    expect(useBuilder.getState().spec.wells.y).toEqual([]);
    useBuilder.getState().redo();
    expect(useBuilder.getState().spec.wells.y).toEqual(['planned']);
    expect(useBuilder.getState().canRedo).toBe(true);

    useBuilder.getState().apply('Style', (s) => ({ ...s, style: { chartArea: { cornerRadius: 6 } } }));
    useBuilder.getState().copyStyle();
    useBuilder.getState().load(emptySpec());
    useBuilder.getState().pasteStyle();
    expect(toChartSpec(useBuilder.getState().spec).style?.chartArea?.cornerRadius).toBe(6);
    useBuilder.getState().undo();
    expect(toChartSpec(useBuilder.getState().spec).style?.chartArea?.cornerRadius).toBeUndefined();
  });

  it('format painter applies the copied style once', () => {
    useBuilder.getState().apply('Style', (s) => ({ ...s, style: { chartArea: { cornerRadius: 4 } } }));
    useBuilder.getState().copyStyle();
    useBuilder.getState().setPainter(true);
    expect(useBuilder.getState().painterActive).toBe(true);
    expect(useBuilder.getState().takePaint()).toMatchObject({ element: 'chartArea', values: { cornerRadius: 4 } });
    expect(useBuilder.getState().painterActive).toBe(false);
    expect(useBuilder.getState().takePaint()).toBeNull();
    expect(builderStack()).toBeDefined();
  });
});

describe('undoable document stores', () => {
  it('track dirty state and clear history on load', () => {
    const useDoc = createUndoableDoc(() => ({ n: 0 }));
    useDoc.getState().apply('inc', (d) => ({ n: d.n + 1 }));
    expect(useDoc.getState().dirty).toBe(true);
    expect(useDoc.getState().canUndo).toBe(true);
    useDoc.getState().load({ n: 5 }, { id: 'x', version: 1, name: 'X' });
    expect(useDoc.getState().canUndo).toBe(false);
    expect(useDoc.getState().dirty).toBe(false);
    expect(useDoc.getState().saved?.name).toBe('X');
  });
});
