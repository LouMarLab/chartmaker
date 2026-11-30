/**
 * Trendline regressions implemented from scratch (Excel parity, research D AL-60..66):
 *
 * - linear `y = m·x + b` (least squares; optional fixed intercept → `m = Σx(y−b)/Σx²`)
 * - exponential `y = c·e^(b·x)` fitted on (x, ln y); R² on the transformed data (Excel behaviour)
 * - logarithmic `y = c·ln(x) + b` (x > 0)
 * - power `y = c·x^b` fitted on (ln x, ln y); R² on the transformed data
 * - polynomial order 2–6 via Householder QR on a centred/scaled Vandermonde matrix, de-scaled afterwards
 * - moving average (trailing, period p, first value at index p−1)
 *
 * With a fixed intercept R² uses the uncentred total sum of squares Σ(y−b)² (as LINEST with const = FALSE).
 *
 * @packageDocumentation
 */
import type { TrendlineType } from '@chartmaker/contracts';

/** A fitted model. */
export interface Regression {
  type: TrendlineType;
  /** Model coefficients (linear: [b, m]; polynomial: [a0..an]; exponential/power: [c, b]; log: [b, c]). */
  coefficients: number[];
  predict(x: number): number;
  rSquared: number;
  /** Excel-style equation, e.g. `y = 0.6x + 2.2`. */
  equation: string;
  /** Number of points used. */
  n: number;
}

/** Arithmetic mean (NaN for empty input). */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

/** Sample standard deviation (n − 1). */
export function sampleStdev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  let ss = 0;
  for (const v of values) ss += (v - m) * (v - m);
  return Math.sqrt(ss / (values.length - 1));
}

/** Median (average of middle pair for even n). */
export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/** Coefficient of determination. `fixedOrigin` → uncentred total sum of squares around `origin`. */
export function rSquared(ys: readonly number[], preds: readonly number[], fixedOrigin?: number): number {
  const m = fixedOrigin ?? mean(ys);
  let ssRes = 0;
  let ssTot = 0;
  ys.forEach((y, i) => {
    ssRes += (y - (preds[i] as number)) ** 2;
    ssTot += (y - m) ** 2;
  });
  return ssTot === 0 ? 1 : 1 - ssRes / ssTot;
}

/** Formats a coefficient Excel-"General"-like with ≈5 significant digits. */
export function formatCoefficient(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e6 || abs < 1e-4) return v.toExponential(4).replace(/\.?0+e/, 'e').toUpperCase();
  return String(Number(v.toPrecision(5)));
}

const SUPERSCRIPT: Record<string, string> = { '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶' };

function joinTerms(terms: { coef: number; suffix: string }[]): string {
  const parts: string[] = [];
  for (const t of terms) {
    if (t.coef === 0 && terms.length > 1) continue;
    const body = `${formatCoefficient(Math.abs(t.coef))}${t.suffix}`;
    if (parts.length === 0) parts.push(t.coef < 0 ? `-${body}` : body);
    else parts.push(t.coef < 0 ? `- ${body}` : `+ ${body}`);
  }
  return `y = ${parts.join(' ') || '0'}`;
}

function pairs(xs: readonly number[], ys: readonly number[], ok: (x: number, y: number) => boolean): [number[], number[]] {
  const px: number[] = [];
  const py: number[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    const x = xs[i] as number;
    const y = ys[i] as number;
    if (Number.isFinite(x) && Number.isFinite(y) && ok(x, y)) {
      px.push(x);
      py.push(y);
    }
  }
  return [px, py];
}

/** Ordinary least squares `y = m x + b` (optionally through a fixed intercept). */
function linearCore(xs: number[], ys: number[], intercept?: number): { m: number; b: number } {
  if (intercept !== undefined) {
    let sxy = 0;
    let sxx = 0;
    xs.forEach((x, i) => {
      sxy += x * ((ys[i] as number) - intercept);
      sxx += x * x;
    });
    return { m: sxx === 0 ? 0 : sxy / sxx, b: intercept };
  }
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  xs.forEach((x, i) => {
    sxy += (x - mx) * ((ys[i] as number) - my);
    sxx += (x - mx) ** 2;
  });
  const m = sxx === 0 ? 0 : sxy / sxx;
  return { m, b: my - m * mx };
}

/** Linear trend. */
export function fitLinear(xs: readonly number[], ys: readonly number[], intercept?: number): Regression {
  const [px, py] = pairs(xs, ys, () => true);
  const { m, b } = linearCore(px, py, intercept);
  const predict = (x: number): number => m * x + b;
  return {
    type: 'linear',
    coefficients: [b, m],
    predict,
    rSquared: rSquared(py, px.map(predict), intercept),
    equation: joinTerms([
      { coef: m, suffix: 'x' },
      { coef: b, suffix: '' },
    ]),
    n: px.length,
  };
}

/** Exponential trend `y = c·e^(b·x)` (y > 0). */
export function fitExponential(xs: readonly number[], ys: readonly number[], intercept?: number): Regression {
  const [px, py] = pairs(xs, ys, (_x, y) => y > 0);
  const ly = py.map(Math.log);
  const fixed = intercept !== undefined && intercept > 0 ? Math.log(intercept) : undefined;
  const { m, b } = linearCore(px, ly, fixed);
  const c = Math.exp(b);
  return {
    type: 'exponential',
    coefficients: [c, m],
    predict: (x) => c * Math.exp(m * x),
    rSquared: rSquared(ly, px.map((x) => b + m * x), fixed),
    equation: `y = ${formatCoefficient(c)}e^(${formatCoefficient(m)}x)`,
    n: px.length,
  };
}

/** Logarithmic trend `y = c·ln(x) + b` (x > 0). */
export function fitLogarithmic(xs: readonly number[], ys: readonly number[]): Regression {
  const [px, py] = pairs(xs, ys, (x) => x > 0);
  const lx = px.map(Math.log);
  const { m, b } = linearCore(lx, py);
  const predict = (x: number): number => m * Math.log(x) + b;
  return {
    type: 'logarithmic',
    coefficients: [b, m],
    predict,
    rSquared: rSquared(py, px.map(predict)),
    equation: joinTerms([
      { coef: m, suffix: 'ln(x)' },
      { coef: b, suffix: '' },
    ]),
    n: px.length,
  };
}

/** Power trend `y = c·x^b` (x, y > 0). */
export function fitPower(xs: readonly number[], ys: readonly number[]): Regression {
  const [px, py] = pairs(xs, ys, (x, y) => x > 0 && y > 0);
  const lx = px.map(Math.log);
  const ly = py.map(Math.log);
  const { m, b } = linearCore(lx, ly);
  const c = Math.exp(b);
  return {
    type: 'power',
    coefficients: [c, m],
    predict: (x) => c * Math.pow(x, m),
    rSquared: rSquared(ly, lx.map((x) => b + m * x)),
    equation: `y = ${formatCoefficient(c)}x^${formatCoefficient(m)}`,
    n: px.length,
  };
}

/**
 * Least squares solution of `A·c = y` by Householder QR (A is rows×cols, rows ≥ cols). Returns the coefficient
 * vector; rank-deficient columns get 0.
 */
export function leastSquaresQR(a: number[][], y: number[]): number[] {
  const rows = a.length;
  const cols = a[0]?.length ?? 0;
  const r = a.map((row) => [...row]);
  const qty = [...y];
  for (let k = 0; k < cols; k++) {
    let norm = 0;
    for (let i = k; i < rows; i++) norm += (r[i]?.[k] as number) ** 2;
    norm = Math.sqrt(norm);
    if (norm < 1e-300) continue;
    const rkk = r[k]?.[k] as number;
    const alpha = rkk > 0 ? -norm : norm;
    const v: number[] = new Array<number>(rows).fill(0);
    v[k] = rkk - alpha;
    for (let i = k + 1; i < rows; i++) v[i] = r[i]?.[k] as number;
    let vnorm2 = 0;
    for (let i = k; i < rows; i++) vnorm2 += (v[i] as number) ** 2;
    if (vnorm2 < 1e-300) continue;
    for (let j = k; j < cols; j++) {
      let dot = 0;
      for (let i = k; i < rows; i++) dot += (v[i] as number) * (r[i]?.[j] as number);
      const f = (2 * dot) / vnorm2;
      for (let i = k; i < rows; i++) (r[i] as number[])[j] = (r[i]?.[j] as number) - f * (v[i] as number);
    }
    let dot = 0;
    for (let i = k; i < rows; i++) dot += (v[i] as number) * (qty[i] as number);
    const f = (2 * dot) / vnorm2;
    for (let i = k; i < rows; i++) qty[i] = (qty[i] as number) - f * (v[i] as number);
  }
  const c = new Array<number>(cols).fill(0);
  for (let k = cols - 1; k >= 0; k--) {
    const rkk = r[k]?.[k] as number;
    if (Math.abs(rkk) < 1e-12) continue;
    let s = qty[k] as number;
    for (let j = k + 1; j < cols; j++) s -= (r[k]?.[j] as number) * (c[j] as number);
    c[k] = s / rkk;
  }
  return c;
}

function binomial(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** Polynomial trend of order 2–6. */
export function fitPolynomial(
  xs: readonly number[],
  ys: readonly number[],
  order: number,
  intercept?: number,
): Regression {
  const n = Math.max(2, Math.min(6, Math.round(order)));
  const [px, py] = pairs(xs, ys, () => true);
  const fixed = intercept !== undefined;
  // Scale (and, without a fixed intercept, centre) x for conditioning.
  const centre = fixed ? 0 : mean(px);
  const spread = Math.max(...px.map((x) => Math.abs(x - centre)), 1e-12);
  const t = px.map((x) => (x - centre) / spread);
  const firstPower = fixed ? 1 : 0;
  const a = t.map((ti) => Array.from({ length: n + 1 - firstPower }, (_, j) => Math.pow(ti, j + firstPower)));
  const target = fixed ? py.map((y) => y - (intercept as number)) : py;
  const sol = leastSquaresQR(a, target);
  const tCoef = fixed ? [0, ...sol] : sol; // coefficients in t
  // De-scale: Σ a_k ((x − m)/s)^k → Σ c_j x^j.
  const coef = new Array<number>(n + 1).fill(0);
  tCoef.forEach((ak, k) => {
    const scaled = ak / Math.pow(spread, k);
    for (let j = 0; j <= k; j++) coef[j] = (coef[j] as number) + scaled * binomial(k, j) * Math.pow(-centre, k - j);
  });
  if (fixed) coef[0] = intercept as number;
  const predict = (x: number): number => coef.reduce((s, c, j) => s + c * Math.pow(x, j), 0);
  const terms = coef
    .map((c, j) => ({ coef: c, suffix: j === 0 ? '' : j === 1 ? 'x' : `x${SUPERSCRIPT[String(j)] ?? `^${j}`}` }))
    .reverse();
  return {
    type: 'polynomial',
    coefficients: coef,
    predict,
    rSquared: rSquared(py, px.map(predict), intercept),
    equation: joinTerms(terms),
    n: px.length,
  };
}

/** Trailing moving average; `null` until `period` values are available. Missing values are skipped. */
export function movingAverage(ys: readonly (number | null)[], period: number): (number | null)[] {
  const p = Math.max(2, Math.round(period));
  const out: (number | null)[] = [];
  const window: number[] = [];
  for (const y of ys) {
    if (y !== null && Number.isFinite(y)) {
      window.push(y);
      if (window.length > p) window.shift();
    }
    out.push(window.length === p && y !== null ? mean(window) : null);
  }
  return out;
}

/** Fits a trendline model by type. Returns `null` when too few valid points. */
export function fitTrend(
  type: Exclude<TrendlineType, 'movingAverage'>,
  xs: readonly number[],
  ys: readonly number[],
  opts: { order?: number; intercept?: number } = {},
): Regression | null {
  let r: Regression;
  switch (type) {
    case 'linear':
      r = fitLinear(xs, ys, opts.intercept);
      break;
    case 'exponential':
      r = fitExponential(xs, ys, opts.intercept);
      break;
    case 'logarithmic':
      r = fitLogarithmic(xs, ys);
      break;
    case 'power':
      r = fitPower(xs, ys);
      break;
    default:
      r = fitPolynomial(xs, ys, opts.order ?? 2, opts.intercept);
  }
  return r.n >= 2 ? r : null;
}
