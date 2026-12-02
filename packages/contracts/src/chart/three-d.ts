/**
 * True 3-D chart types (Excel parity: research D CT-07/08/19/25/27, CO-07..09, EL-44, EL-107) and their options.
 * The chart engine projects them into the ordinary scene graph (filled polygons drawn back to front), so every
 * renderer and exporter keeps working. All 3-D types are separate chart types; no existing type changes.
 *
 * @packageDocumentation
 */

/** The true 3-D chart types. */
export type ThreeDChartType = 'column3d' | 'bar3d' | 'line3d' | 'area3d' | 'pie3d' | 'doughnut3d';

/**
 * Shape of 3-D columns and bars (CT-08), named as in OOXML `c:shape`: `box`, `pyramid` (Excel "Full Pyramid"),
 * `pyramidToMax` ("Partial Pyramid": a slice of one pyramid whose apex sits at the value-axis maximum), `cone`
 * ("Full Cone"), `coneToMax` ("Partial Cone") and `cylinder`.
 */
export type Column3DShape = 'box' | 'pyramid' | 'pyramidToMax' | 'cone' | 'coneToMax' | 'cylinder';

/** 3-D format / 3-D rotation options of the 3-D chart types (CO-07..09, CT-08, EL-44, EL-107). */
export interface ThreeDOptions {
  /**
   * Rotation about the vertical axis in degrees, 0..359.9 (Excel "X Rotation"). Default 20; 3-D pie / doughnut: 0
   * (the angle of the first slice).
   */
  rotationX?: number;
  /** Elevation of the viewpoint in degrees, −90..90 (Excel "Y Rotation"). Default 15; pie / doughnut 30 (0..90). */
  rotationY?: number;
  /** Field of view in degrees, 0..120 (Excel "Perspective"; 0 = parallel projection). Default 15. */
  perspective?: number;
  /**
   * Right-angle axes: the front plane is drawn undistorted and the depth axis is an oblique offset (perspective is
   * ignored). Default true for clustered / stacked / 100 % columns and bars, false for the depth-axis column, 3-D
   * line and 3-D area. Not used by pies.
   */
  rightAngleAxes?: boolean;
  /** Depth of the chart as % of the base, 20..2000 (Excel "Depth (% of base)"). Default 100. */
  depthPercent?: number;
  /**
   * Height of the chart as % of the base, 5..500 (Excel "Height (% of base)"); omitted = autoscale (fit the plot
   * area). 3-D pie / doughnut: thickness, default 100 (a quarter of the radius).
   */
  heightPercent?: number;
  /** Gap between rows on the depth axis as % of the column depth, 0..500 (Excel "Gap Depth"). Default 150. */
  gapDepth?: number;
  /** Gap between categories as % of the column width, 0..500 (Excel "Gap Width"). Default 150. */
  gapWidth?: number;
  /** Column / bar shape (CT-08). Default `box`. */
  shape?: Column3DShape;
  /** Per-series shapes (series key → shape), like Excel's per-series "Column shape". */
  seriesShapes?: Record<string, Column3DShape>;
  /** Series in reverse order on the depth axis (EL-44). Default false. */
  reverseSeries?: boolean;
  /** Fill colour of the back and side walls (EL-107). Default none (Excel 2013+). */
  wallColor?: string;
  /** Fill colour of the floor (EL-107). Default none. */
  floorColor?: string;
}
