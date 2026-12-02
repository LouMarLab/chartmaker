/**
 * JSON Schema fragment for {@link ThreeDOptions} (`ChartSpec.options.threeD`), merged into
 * `chartSpecSchema.properties.options`. `title` annotations give the inspector its labels.
 *
 * @packageDocumentation
 */
import type { JsonSchema } from './schema.js';
import type { ThreeDOptions } from './three-d.js';

const num = (title: string, minimum: number, maximum: number): JsonSchema => ({ type: 'number', title, minimum, maximum });
const shape: JsonSchema = { enum: ['box', 'pyramid', 'pyramidToMax', 'cone', 'coneToMax', 'cylinder'] };

/** Schema of `options.threeD` (keys in the order of {@link ThreeDOptions}). */
export const threeDOptionSchema: JsonSchema = {
  type: 'object',
  title: '3-D format / 3-D rotation',
  properties: {
    rotationX: num('X rotation (°)', 0, 360),
    rotationY: num('Y rotation (°)', -90, 90),
    perspective: num('Perspective (°)', 0, 120),
    rightAngleAxes: { type: 'boolean', title: 'Right-angle axes' },
    depthPercent: num('Depth (% of base)', 20, 2000),
    heightPercent: num('Height (% of base)', 5, 500),
    gapDepth: num('Gap depth (%)', 0, 500),
    gapWidth: num('Gap width (%)', 0, 500),
    shape: { ...shape, title: 'Column shape' },
    seriesShapes: { type: 'object', title: 'Shape per series', additionalProperties: shape },
    reverseSeries: { type: 'boolean', title: 'Series in reverse order' },
    wallColor: { type: 'string', title: 'Wall colour' },
    floorColor: { type: 'string', title: 'Floor colour' },
  } satisfies Record<keyof ThreeDOptions, JsonSchema>,
  additionalProperties: false,
};
