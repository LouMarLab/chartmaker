/**
 * @chartmaker/inspector — the schema-driven format pane for every chart element (research D CU-01..35).
 *
 * `<Inspector spec selection onChange />` edits one element through a declarative property schema
 * (`propertySchemaFor`), producing immutable spec updates with an undo description. Pure helpers:
 * `copyStyle` / `pasteStyle` (copy/paste style, format painter), `selectionFromMark` (open the inspector on a
 * clicked mark), colour checks for the palette editor.
 *
 * @packageDocumentation
 */
export { Inspector, applyPropertyChange } from './Inspector.js';
export type { InspectorProps } from './Inspector.js';
export {
  AxisValueField,
  BooleanField,
  ColorField,
  FillEditor,
  FontEditor,
  FONT_FAMILIES,
  GlowEditor,
  JsonField,
  ListField,
  MarkerEditor,
  MultiSelectField,
  NumberField,
  OpacityField,
  PropertyEditor,
  SelectField,
  ShadowEditor,
  SpacingEditor,
  StrokeEditor,
  TextField,
} from './editors.js';
export type { EditorProps } from './editors.js';
export { ACCESSIBLE_PALETTE_ID, ChartStyleGallery, PALETTE_GROUPS, PaletteEditor, ThemePicker } from './palette.js';
export { PictureFillEditor, PresetGradientPicker, TextureEditor } from './editors.js';
export { PICTURE_MAX_SIDE, browserPictureCodec, pictureFillFromFile } from './picture.js';
export type { DecodedPicture, PictureCodec } from './picture.js';
export { SeriesOrderControl, moveSeries, seriesKeysOf } from './series-order.js';
export type { SeriesOrderControlProps } from './series-order.js';
export type { ChartStyleGalleryProps, PaletteEditorProps, ThemePickerProps } from './palette.js';
export { INSPECTABLE_ELEMENTS, familyOptionPaths, humanize, propertyFromSchema, propertySchemaFor, styleProperties } from './schema.js';
export type { ControlKind, ControlOption, PropertyDef, PropertyGroup, StyleSlots } from './schema.js';
export { selectionFromMark, selectionLabel, unescapeIdPart } from './selection.js';
export type { ElementSelection, ElementType } from './selection.js';
export { ensureElement, getIn, setIn, seriesIndex } from './paths.js';
export type { Path } from './paths.js';
export { copyStyle, pasteStyle } from './style.js';
export { RESET_PATHS, hasManualFormatting, resetElementFormatting } from './reset.js';
export { ExtendedPropertyEditor, FontEffectsFields, LayoutEditor, RunsEditor, TextOptionsEditor, UNDERLINE_OPTIONS, nextLayout } from './text-editors.js';
export { TITLE_TOKENS_HELP } from './schema.js';
export type { CopiedStyle } from './style.js';
export { contrastRatio, deltaE, luminance, paletteIssues, parseColorList, simulateCvd } from './color.js';
export type { CvdType, PaletteIssue } from './color.js';
