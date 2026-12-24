import { describe, expect, it } from 'vitest';
import {
  clampTradingDaysPerYear,
  daysToTarget,
  horizonDays,
  milestones,
  requiredDailyToHitByDate,
  sanitizeHoldings,
  simulate,
  tradingDayToDate,
  type Assumptions,
  type Holding,
  type SimulationInput,
} from './engine';

const NO_GROWTH: Assumptions = {
  concentratedGrowthAnnual: 0,
  restGrowthAnnual: 0,
  tradingDaysPerYear: 252,
};

/**
 * Hand-computed reference portfolio:
 *   Concentrated: $3,000 (30% of $10,000), $0/day
 *   Rest:         $7,000,                  $100/day
 * With zero growth, weight after d days = 3000 / (10000 + 100d).
 *   <= 20%  ->  d >= 50
 *   <= 15%  ->  d >= 100
 *   <= 10%  ->  d >= 200
 */
const referenceHoldings: Holding[] = [
  { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 0 },
  { id: 'rest', name: 'Everything Else', value: 7000, daily: 100 },
];

const reference: SimulationInput = {
  holdings: referenceHoldings,
  concentratedId: 'conc',
  targetWeight: 0.1,
  assumptions: NO_GROWTH,
};

describe('simulate — zero-growth dilution math', () => {
  it('reports the current weight', () => {
    expect(simulate(reference).currentWeight).toBeCloseTo(0.3, 10);
  });

  it('hits 10% in exactly 200 trading days', () => {
    expect(daysToTarget(reference)).toBe(200);
  });

  it('weight at day 100 is exactly 15%', () => {
    const { series } = simulate(reference);
    expect(series[100].weight).toBeCloseTo(0.15, 10);
    expect(series[100].totalValue).toBeCloseTo(20000, 6);
    expect(series[100].concentratedValue).toBeCloseTo(3000, 6);
  });

  it('total new money by target is $100/day x 200 days', () => {
    expect(simulate(reference).newMoneyByTarget).toBe(20000);
  });

  it('extra $100/day halves the time to 100 days', () => {
    // weight = 3000 / (10000 + 200d) <= 10%  ->  d >= 100
    expect(daysToTarget({ ...reference, extraDaily: 100 })).toBe(100);
  });
});

describe('simulate — edge cases', () => {
  it('already at/below target returns 0 days', () => {
    const input: SimulationInput = {
      ...reference,
      holdings: [
        { id: 'conc', name: 'Small', value: 500, daily: 0 },
        { id: 'rest', name: 'Rest', value: 9500, daily: 100 },
      ],
    };
    const result = simulate(input);
    expect(result.currentWeight).toBeCloseTo(0.05, 10);
    expect(result.daysToTarget).toBe(0);
    expect(result.newMoneyByTarget).toBe(0);
  });

  it('unreachable when recurrings only buy the concentrated holding', () => {
    const input: SimulationInput = {
      ...reference,
      maxDays: 500,
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 100 },
        { id: 'rest', name: 'Everything Else', value: 7000, daily: 0 },
      ],
    };
    const result = simulate(input);
    expect(result.daysToTarget).toBeNull();
    expect(result.newMoneyByTarget).toBeNull();
    // Weight rises instead of falling: 3000+100*500 over 10000+100*500.
    const last = result.series[result.series.length - 1];
    expect(last.weight).toBeCloseTo(53000 / 60000, 10);
  });

  it('throws for an unknown concentrated holding id', () => {
    expect(() => simulate({ ...reference, concentratedId: 'nope' })).toThrow(/not found/);
  });
});

describe('milestones', () => {
  it('crosses 20% / 15% / 10% at days 50 / 100 / 200', () => {
    expect(milestones(reference, [0.2, 0.15, 0.1])).toEqual([
      { weight: 0.2, day: 50 },
      { weight: 0.15, day: 100 },
      { weight: 0.1, day: 200 },
    ]);
  });
});

describe('requiredDailyToHitByDate', () => {
  // No existing recurrings: weight = 3000 / (10000 + x*d).
  // To hit 10% by day 200: 10000 + 200x >= 30000  ->  x >= $100/day.
  const noRecurrings: SimulationInput = {
    ...reference,
    holdings: [
      { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 0 },
      { id: 'rest', name: 'Everything Else', value: 7000, daily: 0 },
    ],
  };

  it('solves the hand-computed $100/day for a 200-day deadline', () => {
    const required = requiredDailyToHitByDate(noRecurrings, 200);
    expect(required).not.toBeNull();
    expect(required!).toBeGreaterThanOrEqual(100);
    expect(required!).toBeLessThan(100.05);
  });

  it('the solved amount actually hits the deadline, one cent less does not', () => {
    const required = requiredDailyToHitByDate(noRecurrings, 200)!;
    expect(daysToTarget({ ...noRecurrings, extraDaily: required })).toBeLessThanOrEqual(200);
    expect(daysToTarget({ ...noRecurrings, extraDaily: required - 0.01 })).toBeGreaterThan(200);
  });

  it('returns 0 when the current plan already hits the deadline', () => {
    expect(requiredDailyToHitByDate(reference, 200)).toBe(0);
    expect(requiredDailyToHitByDate(reference, 365)).toBe(0);
  });

  it('returns null for an impossible zero-day deadline above target', () => {
    expect(requiredDailyToHitByDate(reference, 0)).toBeNull();
  });
});

describe('growth differential', () => {
  it('concentrated holding outgrowing the rest slows dilution', () => {
    const equal = daysToTarget({
      ...reference,
      assumptions: { concentratedGrowthAnnual: 0.08, restGrowthAnnual: 0.08, tradingDaysPerYear: 252 },
    });
    const outgrowing = daysToTarget({
      ...reference,
      assumptions: { concentratedGrowthAnnual: 0.3, restGrowthAnnual: 0, tradingDaysPerYear: 252 },
    });
    expect(equal).not.toBeNull();
    expect(outgrowing === null || outgrowing > equal!).toBe(true);
  });

  it('rest outgrowing the concentrated holding speeds dilution', () => {
    const helped = daysToTarget({
      ...reference,
      assumptions: { concentratedGrowthAnnual: 0, restGrowthAnnual: 0.2, tradingDaysPerYear: 252 },
    });
    expect(helped).not.toBeNull();
    expect(helped!).toBeLessThan(200); // faster than the zero-growth baseline
  });

  it('equal growth on both sides with no recurrings never dilutes', () => {
    const input: SimulationInput = {
      ...reference,
      maxDays: 252,
      assumptions: { concentratedGrowthAnnual: 0.1, restGrowthAnnual: 0.1, tradingDaysPerYear: 252 },
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 0 },
        { id: 'rest', name: 'Everything Else', value: 7000, daily: 0 },
      ],
    };
    const result = simulate(input);
    expect(result.daysToTarget).toBeNull();
    expect(result.series[252].weight).toBeCloseTo(0.3, 10);
  });
});

describe('tradingDayToDate', () => {
  it('skips weekends: Friday + 1 trading day = Monday', () => {
    // 25 Dec 2026 is a Friday; +1 trading day lands Mon 28 Dec 2026.
    const result = tradingDayToDate(new Date(2026, 11, 25), 1);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(11);
    expect(result.getDate()).toBe(28);
  });

  it('zero trading days returns the same date', () => {
    const result = tradingDayToDate(new Date(2026, 11, 22), 0);
    expect(result.getDate()).toBe(22);
  });
});

describe('trading-days-per-year clamp + 10-year horizon (QE M2)', () => {
  it('clamps absurd inputs to 200..365, non-finite to 252', () => {
    expect(clampTradingDaysPerYear(100000)).toBe(365);
    expect(clampTradingDaysPerYear(3)).toBe(200);
    expect(clampTradingDaysPerYear(0)).toBe(200);
    expect(clampTradingDaysPerYear(-50)).toBe(200);
    expect(clampTradingDaysPerYear(Number.NaN)).toBe(252);
    expect(clampTradingDaysPerYear(252)).toBe(252);
    expect(clampTradingDaysPerYear(365)).toBe(365);
  });

  it('horizon is exactly 10 years on the chosen basis', () => {
    expect(horizonDays(252)).toBe(2520);
    expect(horizonDays(365)).toBe(3650);
    expect(horizonDays(200)).toBe(2000);
    expect(horizonDays(100000)).toBe(3650); // clamped first
  });

  it('default simulation gives up at 10 * tradingDaysPerYear, not fixed 2520', () => {
    const unreachable: SimulationInput = {
      ...reference,
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 100 },
        { id: 'rest', name: 'Everything Else', value: 7000, daily: 0 },
      ],
    };
    const at365 = simulate({
      ...unreachable,
      assumptions: { ...NO_GROWTH, tradingDaysPerYear: 365 },
    });
    expect(at365.daysToTarget).toBeNull();
    expect(at365.series[at365.series.length - 1].day).toBe(3650);

    const at200 = simulate({
      ...unreachable,
      assumptions: { ...NO_GROWTH, tradingDaysPerYear: 200 },
    });
    expect(at200.series[at200.series.length - 1].day).toBe(2000);
  });

  it('typing 100000 behaves exactly like 365 in the engine', () => {
    const growth = { concentratedGrowthAnnual: 0.2, restGrowthAnnual: 0.05 };
    const absurd = simulate({
      ...reference,
      assumptions: { ...growth, tradingDaysPerYear: 100000 },
    });
    const clamped = simulate({
      ...reference,
      assumptions: { ...growth, tradingDaysPerYear: 365 },
    });
    expect(absurd.daysToTarget).toBe(clamped.daysToTarget);
    expect(absurd.series.length).toBe(clamped.series.length);
  });
});

describe('negative values/recurrings are clamped consistently (QE M3)', () => {
  it('sanitizeHoldings clamps value and daily to >= 0', () => {
    expect(
      sanitizeHoldings([
        { id: 'a', name: 'A', value: -3000, daily: -5 },
        { id: 'b', name: 'B', value: 7000, daily: 10 },
        { id: 'c', name: 'C', value: Number.NaN, daily: Number.POSITIVE_INFINITY },
      ]),
    ).toEqual([
      { id: 'a', name: 'A', value: 0, daily: 0 },
      { id: 'b', name: 'B', value: 7000, daily: 10 },
      { id: 'c', name: 'C', value: 0, daily: 0 },
    ]);
  });

  it('a negative recurring is treated as $0/day, not as selling', () => {
    const input: SimulationInput = {
      ...reference,
      maxDays: 500,
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 0 },
        { id: 'rest', name: 'Everything Else', value: 7000, daily: -100 },
      ],
    };
    const result = simulate(input);
    expect(result.currentWeight).toBeCloseTo(0.3, 10);
    expect(result.daysToTarget).toBeNull(); // weight never moves at zero growth
    expect(result.series[500].totalValue).toBeCloseTo(10000, 6);
  });

  it('a negative holding value is treated as $0 in weight and totals', () => {
    const result = simulate({
      ...reference,
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 3000, daily: 0 },
        { id: 'rest', name: 'Everything Else', value: -7000, daily: 100 },
      ],
    });
    expect(result.currentWeight).toBeCloseTo(1, 10); // 3000 / (3000 + 0)
    expect(result.series[0].totalValue).toBeCloseTo(3000, 6);
  });

  it('a negative extraDaily is treated as 0, including new-money totals', () => {
    const result = simulate({ ...reference, extraDaily: -50 });
    expect(result.daysToTarget).toBe(200);
    expect(result.newMoneyByTarget).toBe(20000);
  });
});

describe('tradingDayToDate on non-252 bases (QE M2)', () => {
  const calendarDaysBetween = (a: Date, b: Date) =>
    Math.round((b.getTime() - a.getTime()) / 86_400_000);

  it('one year of trading days lands ~one calendar year out on every basis', () => {
    const from = new Date(2027, 0, 4); // Monday
    for (const basis of [200, 252, 365]) {
      const landed = tradingDayToDate(from, basis, basis);
      const diff = calendarDaysBetween(from, landed);
      expect(diff).toBeGreaterThanOrEqual(363);
      expect(diff).toBeLessThanOrEqual(368); // 365.25 + possible weekend roll
    }
  });

  it('at 365/year dates advance day-for-day, weekends included', () => {
    // Friday 25 Dec 2026 + 1 daily-market day = Saturday 26 Dec.
    const result = tradingDayToDate(new Date(2026, 11, 25), 1, 365);
    expect(result.getDate()).toBe(26);
    // +365 days = 25 Dec 2027 exactly.
    const year = tradingDayToDate(new Date(2026, 11, 25), 365, 365);
    expect([year.getFullYear(), year.getMonth(), year.getDate()]).toEqual([2027, 11, 25]);
  });

  it('absurd bases are clamped before converting', () => {
    const from = new Date(2027, 0, 4);
    expect(tradingDayToDate(from, 365, 100000).getTime()).toBe(
      tradingDayToDate(from, 365, 365).getTime(),
    );
  });

  it('252 basis still skips weekends for short hops', () => {
    // Monday + 5 trading days = the following Monday.
    const result = tradingDayToDate(new Date(2026, 11, 21), 5, 252);
    expect([result.getMonth(), result.getDate()]).toEqual([11, 28]);
  });
});

describe('QE 2026-12-24 regressions', () => {
  it('deadline solver quotes the minimal cent, never a cent over', () => {
    // Zero growth: $1,000 concentrated / $7,000.30 rest, no recurrings.
    // Hitting 10% by day 90 needs total >= $10,000, i.e. extra >=
    // (10000 - 8000.30) / 90 = $22.2188…/day, so the minimal cent is
    // $22.22. A bare ceil of the binary-search bound quoted $22.23,
    // and one cent less than that still hit — breaking the UI promise.
    const input: SimulationInput = {
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 1000, daily: 0 },
        { id: 'rest', name: 'Everything Else', value: 7000.3, daily: 0 },
      ],
      concentratedId: 'conc',
      targetWeight: 0.1,
      assumptions: NO_GROWTH,
    };
    expect(requiredDailyToHitByDate(input, 90)).toBe(22.22);
    expect(daysToTarget({ ...input, extraDaily: 22.22 })).toBeLessThanOrEqual(90);
    expect(daysToTarget({ ...input, extraDaily: 22.21 })).toBeGreaterThan(90);
  });

  it('absurd amounts are capped instead of overflowing to NaN weight', () => {
    const result = simulate({
      ...reference,
      holdings: [
        { id: 'conc', name: 'Concentrated Co', value: 1e308, daily: 1e308 },
        { id: 'rest', name: 'Everything Else', value: 7000, daily: 100 },
      ],
    });
    expect(Number.isFinite(result.currentWeight)).toBe(true);
    expect(result.currentWeight).toBeCloseTo(1, 10);
    for (const point of result.series) {
      expect(Number.isFinite(point.weight)).toBe(true);
      expect(Number.isFinite(point.totalValue)).toBe(true);
    }
  });

  it('growth at or below -100%/yr (or NaN) cannot produce NaN weights', () => {
    for (const annual of [-1.5, -1, Number.NaN]) {
      const result = simulate({
        ...reference,
        assumptions: {
          concentratedGrowthAnnual: annual,
          restGrowthAnnual: annual,
          tradingDaysPerYear: 252,
        },
      });
      expect(result.series.every((p) => Number.isFinite(p.weight))).toBe(true);
    }
    // NaN growth is treated as 0%/yr: the zero-growth answer, 200 days.
    expect(
      daysToTarget({
        ...reference,
        assumptions: {
          concentratedGrowthAnnual: Number.NaN,
          restGrowthAnnual: Number.NaN,
          tradingDaysPerYear: 252,
        },
      }),
    ).toBe(200);
  });
});
