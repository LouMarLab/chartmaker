/**
 * Excel semantics the rebalancing workbook relies on: 1900-system date serials, EDATE/EOMONTH/NETWORKDAYS,
 * TEXT() number formats (half away from zero), ROUNDUP and NORMSDIST.
 *
 * Serials: epoch 1899-12-30 (serial 0), so 46342 = Mon 16-Nov-2026. A fraction is the time of day.
 * All conversions use UTC arithmetic only (no time zones, no wall clock).
 */

const MS_PER_DAY = 86_400_000;
const EPOCH_MS = Date.UTC(1899, 11, 30);

/** DATE(9999,12,31) – the workbook's "open end" date. */
export const MAX_DATE_SERIAL = 2_958_465;

/** Calendar date parts. */
export interface Ymd {
  y: number;
  /** 1..12 */
  m: number;
  /** 1..31 */
  d: number;
}

/** Serial → calendar date (time of day dropped, like INT()). */
export function serialToYmd(serial: number): Ymd {
  const dt = new Date(EPOCH_MS + Math.floor(serial) * MS_PER_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/** DATE(y, m, d) as a serial; month overflow rolls over as in Excel. */
export function dateSerial(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH_MS) / MS_PER_DAY);
}

/** Serial → ISO date "YYYY-MM-DD". */
export function serialToIso(serial: number): string {
  const { y, m, d } = serialToYmd(serial);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** ISO "YYYY-MM-DD" (or "YYYY-MM" = first of the month) → serial; `null` for blank or malformed text. */
export function isoToSerial(iso: string | null | undefined): number | null {
  if (iso == null) return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(iso.trim());
  if (!m) return null;
  return dateSerial(Number(m[1]), Number(m[2]), m[3] === undefined ? 1 : Number(m[3]));
}

/** EDATE(serial, months): same day n months later, clamped to the month end. */
export function edate(serial: number, months: number): number {
  const { y, m, d } = serialToYmd(serial);
  const m0 = y * 12 + (m - 1) + months;
  const ny = Math.floor(m0 / 12);
  const nm = m0 - ny * 12 + 1;
  const last = serialToYmd(dateSerial(ny, nm + 1, 1) - 1).d;
  return dateSerial(ny, nm, Math.min(d, last));
}

/** EOMONTH(serial, months). */
export function eomonth(serial: number, months = 0): number {
  const { y, m } = serialToYmd(serial);
  return dateSerial(y, m + months + 1, 1) - 1;
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayMon0(serial: number): number {
  // serial 2 (1900-01-01) was a Monday.
  return (((Math.floor(serial) - 2) % 7) + 7) % 7;
}

/** NETWORKDAYS(a, b) without holidays: Mon–Fri days in [a, b] (negative when a > b). */
export function networkdays(a: number, b: number): number {
  const lo = Math.floor(a);
  const hi = Math.floor(b);
  if (lo > hi) return -networkdays(hi, lo);
  const days = hi - lo + 1;
  const full = Math.floor(days / 7);
  let n = full * 5;
  const startWd = weekdayMon0(lo);
  for (let i = 0; i < days - full * 7; i++) if ((startWd + i) % 7 < 5) n++;
  return n;
}

/** Quarter label of a serial, e.g. "Q4 2026". */
export function quarterLabel(serial: number): string {
  const { y, m } = serialToYmd(serial);
  return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** TEXT(serial, "dd-mmm-yyyy"), e.g. "15-Nov-2026". */
export function formatDdMmmYyyy(serial: number): string {
  const { y, m, d } = serialToYmd(serial);
  return `${String(d).padStart(2, '0')}-${MONTHS[m - 1]}-${y}`;
}

/** ROUND(x, digits): half away from zero. */
export function roundHalfAway(x: number, digits = 0): number {
  const f = 10 ** digits;
  const r = (Math.sign(x) * Math.floor(Math.abs(x) * f + 0.5)) / f;
  return r === 0 ? 0 : r;
}

/** ROUNDUP(x, 0): away from zero (with a 1e-12 guard against representation noise). */
export function roundUp(x: number): number {
  const r = Math.sign(x) * Math.ceil(Math.abs(x) - 1e-12);
  return r === 0 ? 0 : r;
}

/** TEXT(x, "#,##0"). */
export function textInt(x: number): string {
  const v = roundHalfAway(x);
  const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return v < 0 ? `-${s}` : s;
}

/** TEXT(x, "0%"). */
export function textPct(x: number): string {
  return `${roundHalfAway(x * 100)}%`;
}

/** TEXT(x, "0.0"). */
export function textOneDp(x: number): string {
  return roundHalfAway(x, 1).toFixed(1);
}

// W. J. Cody's rational Chebyshev approximations for erfc (SPECFUN CALERF), ~1e-16 relative accuracy.
const A = [
  3.1611237438705656, 113.86415415105016, 377.485237685302, 3209.3775891384694, 0.18577770618460315,
];
const B = [23.601290952344122, 244.02463793444417, 1282.6165260773723, 2844.236833439171];
const C = [
  0.5641884969886701, 8.883149794388377, 66.11919063714163, 298.6351381974001, 881.952221241769,
  1712.0476126340707, 2051.0783778260716, 1230.3393547979972, 2.1531153547440383e-8,
];
const D = [
  15.744926110709835, 117.6939508913125, 537.1811018620099, 1621.3895745666903, 3290.7992357334597,
  4362.619090143247, 3439.3676741437216, 1230.3393548037495,
];
const P = [
  0.30532663496123236, 0.36034489994980445, 0.12578172611122926, 0.016083785148742275,
  6.587491615298378e-4, 0.016315387137302097,
];
const Q = [
  2.568520192289822, 1.8729528499234604, 0.5279051029514285, 0.06051834131244132,
  0.0023352049762686918,
];
const SQRPI = 0.5641895835477563; // 1/sqrt(pi)

/** Complementary error function erfc(x). */
export function erfc(x: number): number {
  const y = Math.abs(x);
  let result: number;
  if (y <= 0.5) {
    const ysq = y > 1.11e-16 ? y * y : 0;
    let xnum = A[4]! * ysq;
    let xden = ysq;
    for (let i = 0; i < 3; i++) {
      xnum = (xnum + A[i]!) * ysq;
      xden = (xden + B[i]!) * ysq;
    }
    const erfVal = (x * (xnum + A[3]!)) / (xden + B[3]!);
    return 1 - erfVal;
  }
  if (y <= 4) {
    let xnum = C[8]! * y;
    let xden = y;
    for (let i = 0; i < 7; i++) {
      xnum = (xnum + C[i]!) * y;
      xden = (xden + D[i]!) * y;
    }
    result = (xnum + C[7]!) / (xden + D[7]!);
  } else {
    if (y >= 26.55) return x > 0 ? 0 : 2;
    const ysq = 1 / (y * y);
    let xnum = P[5]! * ysq;
    let xden = ysq;
    for (let i = 0; i < 4; i++) {
      xnum = (xnum + P[i]!) * ysq;
      xden = (xden + Q[i]!) * ysq;
    }
    result = (ysq * (xnum + P[4]!)) / (xden + Q[4]!);
    result = (SQRPI - result) / y;
  }
  const ysq = Math.trunc(y * 16) / 16;
  const del = (y - ysq) * (y + ysq);
  result = Math.exp(-ysq * ysq) * Math.exp(-del) * result;
  return x < 0 ? 2 - result : result;
}

/** NORMSDIST(x): standard normal CDF Φ(x). */
export function normCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}
