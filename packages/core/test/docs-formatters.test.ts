// The number and money formatters are shared by the design document and the deployment generators (makeFormatters).
import { describe, expect, it } from 'vitest';
import { makeFormatters } from '../src/index.ts';

describe('document formatters', () => {
  it.each(['en', 'ko'] as const)('%s: a value that rounds to zero carries no sign, and a negative amount has its sign before the currency symbol', (locale) => {
    const { n, usd, usdM, pct } = makeFormatters(locale);
    // "-0 kW" and "-0.0" read as a negative quantity; after rounding the value is zero
    expect(n(-0)).toBe('0');
    expect(n(-0.3)).toBe('0');
    expect(n(-0.04, 1)).toBe('0.0');
    expect(n(-0.004, 2)).toBe('0.00');
    expect(pct(-0.001)).toBe('0%');
    expect(usd(-0.2)).toBe('$0');
    expect(usdM(-2e4)).toBe('$0.0M');
    // a real negative keeps its sign, in front of the amount
    expect(n(-1234.5, 1)).toBe('-1,234.5');
    expect(usd(-1234567)).toBe('-$1,234,567');
    expect(usdM(-2.4e6)).toBe('-$2.4M');
    expect(pct(-12.3456, 1)).toBe('-1,234.6%');
    // … and what was right stays as it was
    expect(n(0)).toBe('0');
    expect(n(1234.5, 1)).toBe('1,234.5');
    expect(usd(1234567)).toBe('$1,234,567');
    expect(usdM(151.1e6)).toBe('$151.1M');
    expect(pct(0.456, 1)).toBe('45.6%');
    expect(n(undefined)).toBe('-');
    expect(n(Number.NaN)).toBe('-');
    expect(n(Number.POSITIVE_INFINITY)).toBe('-');
  });
});
