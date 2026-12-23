import { describe, expect, it } from 'vitest';
import {
  daysToTarget,
  milestones,
  requiredDailyToHitByDate,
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
