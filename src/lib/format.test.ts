import { describe, expect, it } from 'vitest';
import { fmtMoney, fmtMoneyExact, fmtMonths, niceWeightTicks } from './format';

describe('fmtMoneyExact — per-day amounts keep their cents (QE M1/m5)', () => {
  it('deadline-solver amounts display exactly, not rounded to dollars', () => {
    expect(fmtMoneyExact(83.34)).toBe('$83.34'); // was "$83" — following it missed the deadline
    expect(fmtMoneyExact(0.18)).toBe('$0.18'); // was "$0" at a 54-month deadline
    expect(fmtMoneyExact(0)).toBe('$0.00');
  });

  it('recurring totals keep cents', () => {
    expect(fmtMoneyExact(28.5)).toBe('$28.50'); // was "$29"
  });

  it('whole-dollar format remains for large totals', () => {
    expect(fmtMoney(15000)).toBe('$15,000');
    expect(fmtMoney(20000.4)).toBe('$20,000');
  });
});

describe('fmtMonths', () => {
  it('singular/plural grammar', () => {
    expect(fmtMonths(1)).toBe('1 month');
    expect(fmtMonths(12)).toBe('12 months');
  });
});

describe('niceWeightTicks', () => {
  it('28% start -> 0/10/20/30% ticks', () => {
    const { ticks, max } = niceWeightTicks(0.28);
    expect(ticks).toEqual([0, 0.1, 0.2, 0.3]);
    expect(max).toBeCloseTo(0.3, 10);
  });

  it('small weights get small steps, always covering the max', () => {
    const { ticks, max } = niceWeightTicks(0.06);
    // 6% lands exactly on a tick, so one headroom interval is added.
    expect(ticks).toEqual([0, 0.02, 0.04, 0.06, 0.08]);
    expect(max).toBeGreaterThan(0.06);
  });
});

describe('niceWeightTicks — rising-weight series (QE 2026-12-24)', () => {
  it('covers a weight that rises to 75% (chart axis must not clip it)', () => {
    const { ticks, max } = niceWeightTicks(0.75);
    expect(max).toBeGreaterThanOrEqual(0.75);
    expect(ticks[ticks.length - 1]).toBeCloseTo(max, 10);
  });

  it('never puts a tick past 100%', () => {
    const { ticks, max } = niceWeightTicks(1);
    expect(max).toBeCloseTo(1, 10);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(1);
  });
});
