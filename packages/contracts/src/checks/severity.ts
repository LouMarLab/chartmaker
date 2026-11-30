/**
 * Severities and the PVA-11 data-confidence rating scale.
 *
 * @packageDocumentation
 */

/** Severity of a finding (spec §8.1: Info, Review, High). */
export type CheckSeverity = 'info' | 'review' | 'high';

/**
 * CheckSeverity including `ok`, used by the rebalancing data checks (RB-xx), whose workbook statuses are
 * OK (green) / Info (amber) / an action sentence (red → `high`), and by check summaries.
 */
export type CheckSeverityOrOk = 'ok' | CheckSeverity;

/** Severities from lowest to highest (for sorting and "minimum severity" filters). */
export const SEVERITY_ORDER: readonly CheckSeverityOrOk[] = ['ok', 'info', 'review', 'high'];

/**
 * PVA-11 data-confidence rating of a workstream, evaluated in this order (first match wins):
 * No evidence → Not comparable → Insufficient → High review → Good → Review.
 */
export type DataConfidenceRating =
  'No evidence' | 'Not comparable' | 'Insufficient' | 'High review' | 'Good' | 'Review';

/** Ratings in evaluation order. */
export const DATA_CONFIDENCE_RATINGS: readonly DataConfidenceRating[] = [
  'No evidence',
  'Not comparable',
  'Insufficient',
  'High review',
  'Good',
  'Review',
];

/** Colour token and default light/dark hex values for one rating. */
export interface RatingColour {
  /** Design-token name the theme resolves (`rating.good` …). */
  token: string;
  /** Default colour on a light background. */
  light: string;
  /** Default colour on a dark background. */
  dark: string;
}

/**
 * Rating colours (spec §8.2 PVA-11): Good green, Review amber, High review red,
 * Insufficient / No evidence grey, Not comparable blue. Themes may override the hex values via the tokens.
 */
export const DATA_CONFIDENCE_COLOURS: Readonly<Record<DataConfidenceRating, RatingColour>> = {
  Good: { token: 'rating.good', light: '#2E7D32', dark: '#66BB6A' },
  Review: { token: 'rating.review', light: '#B26A00', dark: '#FFB74D' },
  'High review': { token: 'rating.highReview', light: '#C62828', dark: '#EF5350' },
  Insufficient: { token: 'rating.insufficient', light: '#757575', dark: '#9E9E9E' },
  'No evidence': { token: 'rating.noEvidence', light: '#9E9E9E', dark: '#757575' },
  'Not comparable': { token: 'rating.notComparable', light: '#1565C0', dark: '#64B5F6' },
};
