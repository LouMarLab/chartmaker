/**
 * Primitive, documented aliases shared by every contract module.
 *
 * They are plain `string` / `number` at runtime; the aliases (and their `@pattern`
 * annotations, which flow into the generated JSON Schemas) document the expected format.
 *
 * @packageDocumentation
 */

/**
 * Calendar date without time, ISO 8601 `YYYY-MM-DD` (e.g. `2026-11-15`).
 *
 * @pattern ^\d{4}-\d{2}-\d{2}$
 */
export type IsoDate = string;

/**
 * Date-time, ISO 8601 with offset or `Z` (e.g. `2026-11-30T13:46:00Z`). Always passed in by the
 * caller; contracts and engines never read the wall clock.
 *
 * @pattern ^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$
 */
export type IsoDateTime = string;

/**
 * ISO 8601 week key `YYYY-Www` (Monday–Sunday weeks, ISO week-numbering year), e.g. `2026-W45`.
 * Week 53 exists in long years (2026 has 53 weeks: `2026-W53` = 28 Dec 2026 … 3 Jan 2027).
 *
 * @pattern ^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$
 */
export type IsoWeekKey = string;

/**
 * Excel serial date-time in the 1900 date system (epoch 1899-12-30). The integer part is the day,
 * the fraction is the time of day (`.25` = 06:00, `.604166…` = 14:30). Example: `46341` = Sun 15 Nov 2026.
 * Day comparisons must use `Math.floor` of the serial (see docs/DATA_DICTIONARY.md §1.3).
 */
export type ExcelSerial = number;

/**
 * Team / activity code as **text** (`"612"`, `"6100"`, `"P600"`). Never coerce to a number.
 *
 * @pattern ^\S+$
 */
export type TeamCode = string;

/**
 * Canonical hull / project code after normalisation (`S040`, `T120`, `ST01`): prefix letters
 * upper-cased, dot and suffix removed. The raw spelling is kept separately as `sourceProject`.
 *
 * @pattern ^[A-Z]{1,2}\d{2,3}$
 */
export type HullCode = string;

/** Opaque identifier (dataset id, definition id, finding id …). Unique within its collection. */
export type Id = string;

/** A JSON-compatible scalar value used in filters, findings and threshold values. */
export type Scalar = string | number | boolean | null;
