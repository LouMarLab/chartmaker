/**
 * Compiles a chart-engine `ChartSpec` against a `DataTable` with the app's chart theme and mounts it through
 * {@link InteractiveChart} (tooltips with "Show source", crosshair, zoom/pan, legend toggle, brush, keyboard
 * navigation, cross-filter clicks). The compiled scene is registered for report/PowerPoint exports under
 * `instanceId`.
 */
import { useCallback, useEffect, useMemo, type ReactElement } from 'react';
import type { ChartSpec, DataTable, Scalar, Scene } from '@chartmaker/contracts';
import { useChartScheme } from '../theme/chartScheme';
import { adaptSpecColours, appChartTheme } from '../theme/chartTheme';
import { sceneRegistry } from '../integration/charts';
import { InteractiveChart } from './InteractiveChart';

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
  const scheme = useChartScheme();
  const adapted = useMemo(() => adaptSpecColours(spec, scheme), [spec, scheme]);
  const theme = useMemo(() => appChartTheme(scheme), [scheme]);
  const register = useCallback(
    (scene: Scene | null) => {
      onScene?.(scene);
      if (scene) sceneRegistry.set(instanceId, scene);
    },
    [instanceId, onScene],
  );
  useEffect(() => () => void sceneRegistry.delete(instanceId), [instanceId]);
  return (
    <InteractiveChart
      spec={adapted}
      data={data}
      height={height}
      instanceId={instanceId}
      theme={theme}
      onScene={register}
      {...(headingLevel ? { headingLevel } : {})}
      {...(onCrossFilter ? { onCrossFilter } : {})}
    />
  );
}
