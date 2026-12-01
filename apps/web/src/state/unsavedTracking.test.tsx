/** Unsaved-work flags follow the document stores, not the mounted pages (m9). */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { initUnsavedTracking } from './unsavedTracking';
import { hasUnsavedWork, useUnsaved, useUnsavedWork } from './unsavedWork';
import { useDashboard } from '../templates/openStore';
import { useBuilder } from '../explore/builderStore';
import { newDashboard } from '../dashboards/layout';
import { emptySpec } from '../explore/model';

function Page({ dirty }: { dirty: boolean }): ReactElement {
  useUnsavedWork('dashboard', dirty);
  return <p>page</p>;
}

describe('unsaved work (m9)', () => {
  it('keeps a store dirty after its page unmounts, and clears it on save', () => {
    useUnsaved.setState({ dirty: {}, dataLoaded: false });
    useDashboard.getState().load(newDashboard());
    useBuilder.getState().load(emptySpec());
    const stop = initUnsavedTracking();
    expect(hasUnsavedWork()).toBe(false);
    useDashboard.getState().apply('Add tile', (d) => ({ ...d, items: [{ id: 't', kind: 'text', x: 0, y: 0, w: 2, h: 2 }] }));
    const page = render(<Page dirty={useDashboard.getState().dirty} />);
    expect(useUnsaved.getState().dirty['dashboard']).toBe(true);
    page.unmount();
    // Leaving the page keeps the unsaved dashboard flagged: closing the tab still asks.
    expect(hasUnsavedWork()).toBe(true);
    useDashboard.getState().markSaved({ id: 'd1', version: 1, name: 'D' });
    expect(useUnsaved.getState().dirty['dashboard']).toBe(false);
    expect(hasUnsavedWork()).toBe(false);
    useBuilder.getState().apply('Rename', (s) => ({ ...s, title: 'x' }));
    expect(useUnsaved.getState().dirty['explore']).toBe(true);
    stop();
  });
});
