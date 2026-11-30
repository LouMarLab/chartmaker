import { describe, expect, it } from 'vitest';
import {
  fitExponential,
  fitLinear,
  fitLogarithmic,
  fitPolynomial,
  fitPower,
  fitTrend,
  formatCoefficient,
  leastSquaresQR,
  mean,
  median,
  movingAverage,
  rSquared,
  sampleStdev,
} from '../src/stats/regression.js';

const xs = [1, 2, 3, 4, 5];

describe('regressions (Excel parity)', () => {
  it('linear: textbook values', () => {
    const r = fitLinear(xs, [2, 4, 5, 4, 5]);
    expect(r.coefficients[1]).toBeCloseTo(0.6, 12);
    expect(r.coefficients[0]).toBeCloseTo(2.2, 12);
    expect(r.rSquared).toBeCloseTo(0.6, 12);
    expect(r.equation).toBe('y = 0.6x + 2.2');
    expect(r.predict(10)).toBeCloseTo(8.2);
  });

  it('linear with a fixed intercept (LINEST const=FALSE style R²)', () => {
    const r = fitLinear([1, 2, 3], [2, 4, 6], 0);
    expect(r.coefficients).toEqual([0, 2]);
    expect(r.rSquared).toBe(1);
    const off = fitLinear([1, 2, 3], [3, 5, 7], 1);
    expect(off.coefficients[1]).toBeCloseTo(2);
    expect(fitLinear([1, 2, 3], [-1, -3, -5]).equation).toBe('y = -2x + 1');
  });

  it('exponential recovers y = 3e^(0.5x); R² on ln y', () => {
    const r = fitExponential(xs, xs.map((x) => 3 * Math.exp(0.5 * x)));
    expect(r.coefficients[0]).toBeCloseTo(3, 10);
    expect(r.coefficients[1]).toBeCloseTo(0.5, 10);
    expect(r.rSquared).toBeCloseTo(1, 12);
    expect(r.equation).toBe('y = 3e^(0.5x)');
    expect(fitExponential([1, 2], [-1, 5]).n).toBe(1);
    expect(fitExponential(xs, xs.map((x) => 2 * Math.exp(0.3 * x)), 2).coefficients[1]).toBeCloseTo(0.3, 10);
  });

  it('logarithmic and power', () => {
    const lg = fitLogarithmic(xs, xs.map((x) => 2 * Math.log(x) + 1));
    expect(lg.coefficients[1]).toBeCloseTo(2, 10);
    expect(lg.coefficients[0]).toBeCloseTo(1, 10);
    expect(lg.equation).toBe('y = 2ln(x) + 1');
    const pw = fitPower(xs, xs.map((x) => 4 * Math.pow(x, 1.5)));
    expect(pw.coefficients[0]).toBeCloseTo(4, 10);
    expect(pw.coefficients[1]).toBeCloseTo(1.5, 10);
    expect(pw.equation).toBe('y = 4x^1.5');
    expect(pw.predict(4)).toBeCloseTo(32);
  });

  it('polynomial orders 2–6 recover exact polynomials, even far from the origin', () => {
    const p2 = fitPolynomial(xs, xs.map((x) => 0.5 * x * x - 1.2 * x + 3), 2);
    expect(p2.coefficients.map((c) => Math.round(c * 1e6) / 1e6)).toEqual([3, -1.2, 0.5]);
    expect(p2.equation).toBe('y = 0.5x² - 1.2x + 3');
    expect(p2.rSquared).toBeCloseTo(1, 10);
    const far = [20500, 20507, 20514, 20521, 20528, 20535];
    const p3 = fitPolynomial(far, far.map((x) => 1e-6 * (x - 20500) ** 3 + 2), 3);
    expect(p3.predict(20530)).toBeCloseTo(1e-6 * 30 ** 3 + 2, 4);
    const x7 = [0, 1, 2, 3, 4, 5, 6, 7];
    const p6 = fitPolynomial(x7, x7.map((x) => x ** 6 / 100 - x), 6);
    expect(p6.predict(3)).toBeCloseTo(729 / 100 - 3, 6);
    expect(p6.equation).toContain('x⁶');
    expect(fitPolynomial(xs, xs.map((x) => x * x), 9).coefficients).toHaveLength(7);
  });

  it('polynomial with a fixed intercept', () => {
    const r = fitPolynomial(xs, xs.map((x) => 2 * x * x + 3 * x + 5), 2, 5);
    expect(r.coefficients[0]).toBe(5);
    expect(r.coefficients[1]).toBeCloseTo(3, 8);
    expect(r.coefficients[2]).toBeCloseTo(2, 8);
  });

  it('moving average (trailing, skipping blanks)', () => {
    expect(movingAverage([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(movingAverage([1, null, 3, 5], 2)).toEqual([null, null, 2, 4]);
  });

  it('fitTrend dispatches and requires 2 points', () => {
    expect(fitTrend('linear', [1], [1])).toBeNull();
    expect(fitTrend('polynomial', xs, xs, { order: 2 })?.type).toBe('polynomial');
    expect(fitTrend('power', xs, xs)?.type).toBe('power');
    expect(fitTrend('logarithmic', xs, xs)?.type).toBe('logarithmic');
    expect(fitTrend('exponential', xs, xs, { intercept: 1 })?.type).toBe('exponential');
    expect(fitTrend('linear', xs, [1, 2, NaN, 4, 5])?.n).toBe(4);
  });

  it('descriptive helpers', () => {
    expect(mean([])).toBeNaN();
    expect(sampleStdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138089935, 8);
    expect(sampleStdev([1])).toBe(0);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
    expect(rSquared([1, 1], [1, 1])).toBe(1);
    expect(formatCoefficient(0)).toBe('0');
    expect(formatCoefficient(1234567)).toBe('1.2346E+6');
    expect(formatCoefficient(0.00001234)).toBe('1.234E-5');
    expect(leastSquaresQR([[1, 0], [0, 0]], [2, 0])).toEqual([2, 0]);
  });
});
