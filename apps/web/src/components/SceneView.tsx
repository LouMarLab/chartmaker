/**
 * Compiles a chart-engine `ChartSpec` against a `DataTable` with the app's chart theme and mounts it with the
 * engine's interaction controller (tooltips, crosshair, legend toggle, keyboard navigation, cross-filter clicks).
 * The compiled scene is registered for report/PowerPoint exports under `instanceId`.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { ChartSpec, DataTable, Scalar, Scene } from '@chartmaker/contracts';
import { compileChart, mountChart, type ChartView as MountedChart } from '@chartmaker/chart-engine';
import { prefersReducedMotion } from '../theme/themeStore';
import { useChartScheme } from '../theme/chartScheme';
import { adaptSpecColours, appChartTheme } from '../theme/chartTheme';
import { sceneRegistry } from '../integration/charts';

export interface SceneViewProps {
  spec: ChartSpec;
  data: DataTable;
  height: number;
  /** Scopes mark ids; also the export registry key. */
  instanceId: string;
  /** Heading level of the chart title (default 3). */
  headingLevel?: number;
  onCrossFilter?(field: string, value: Scalar): void;
  onScene?(scene: Scene | null): void;
}

/** A mounted engine chart that follows the container width and the colour scheme. */
export function SceneView({ spec, data, height, instanceId, headingLevel, onCrossFilter, onScene }: SceneViewProps): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedChart | null>(null);
  const cross = useRef(onCrossFilter);
  cross.current = onCrossFilter;
  const [width, setWidth] = useState(0);
  const scheme = useChartScheme();
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width) || 600);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (w > 50) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const compiled = useMemo(() => {
    if (width < 50) return null;
    try {
      return compileChart(adaptSpecColours(spec, scheme), data, { width, height, theme: appChartTheme(scheme), instanceId, ...(headingLevel ? { headingLevel } : {}) });
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }, [spec, data, width, height, scheme, instanceId, headingLevel]);
  const scene = compiled && !(compiled instanceof Error) ? compiled.scene : null;
  useEffect(() => {
    onScene?.(scene);
    if (scene) sceneRegistry.set(instanceId, scene);
  }, [scene, instanceId, onScene]);
  useEffect(() => () => void sceneRegistry.delete(instanceId), [instanceId]);
  useEffect(() => {
    const el = host.current;
    if (!el || !scene) return;
    if (!mounted.current) {
      el.innerHTML = '';
      mounted.current = mountChart(el, scene, {
        reducedMotion: prefersReducedMotion(),
        onEvent: (e) => {
          if (e.type !== 'select') return;
          const x = typeof spec.encodings.x === 'string' ? spec.encodings.x : undefined;
          const key = x && x in e.filter ? x : Object.keys(e.filter)[0];
          if (key !== undefined) cross.current?.(key, (e.filter[key] ?? null) as Scalar);
        },
      });
    } else mounted.current.update(scene);
  }, [scene]);
  useEffect(
    () => () => {
      mounted.current?.destroy();
      mounted.current = null;
    },
    [],
  );
  const problems = compiled instanceof Error ? [compiled.message] : (compiled?.diagnostics ?? []).filter((d) => d.level === 'error').map((d) => d.message);
  return (
    <div style={{ margin: 0, minWidth: 0 }}>
      {problems.length ? <p className="callout warning small">{problems.join(' ')}</p> : null}
      <div ref={host} className="engine-chart" data-testid="engine-chart" style={{ minHeight: height }} />
    </div>
  );
}
