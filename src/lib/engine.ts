/**
 * Dilution Planner simulation engine.
 *
 * Pure TypeScript — no React, no DOM, no I/O. Every function is deterministic
 * and unit-tested with hand-computed cases (see engine.test.ts).
 *
 * Model
 * -----
 * - Time advances in trading days. Each day, in order:
 *     1. Growth: the concentrated holding compounds at its assumed annual
 *        rate, every other holding at the "rest" annual rate. Annual rates
 *        are converted to a daily factor: (1 + annual) ^ (1 / tradingDays).
 *     2. Contributions: each holding receives its daily recurring buy.
 *        An optional `extraDaily` amount is spread across the
 *        non-concentrated holdings (proportional to their existing daily
 *        buys, or evenly if they have none).
 * - The concentrated holding is never sold. Its weight only falls because
 *   the rest of the portfolio grows around it — that is the whole point.
 *
 * Input hygiene (QE fixes): holding values/recurrings are clamped to
 * 0..MAX_HOLDING_AMOUNT here and in the UI, so totals, weights and the
 * simulation always agree and absurd inputs (1e308) cannot overflow to
 * Infinity/NaN weights.
 * Trading days per year are clamped to 200..365 (see
 * clampTradingDaysPerYear); the default simulation horizon is exactly
 * 10 years on that basis (10 * tradingDaysPerYear), and calendar dates
 * are derived on the same basis (see tradingDayToDate).
 */

export interface Holding {
  id: string;
  name: string;
  /** Current market value in dollars. */
  value: number;
  /** Recurring buy in dollars per trading day. */
  daily: number;
}

export interface Assumptions {
  /** Assumed annual growth of the concentrated holding, e.g. 0.08 = 8%. */
  concentratedGrowthAnnual: number;
  /** Assumed annual growth of everything else, e.g. 0.08 = 8%. */
  restGrowthAnnual: number;
  /** Trading days per year (252 is the US market convention). */
  tradingDaysPerYear: number;
}

export interface SimulationInput {
  holdings: Holding[];
  concentratedId: string;
  /** Target weight as a fraction, e.g. 0.10 = 10%. */
  targetWeight: number;
  assumptions: Assumptions;
  /** Extra $/day spread across non-concentrated holdings. Default 0. */
  extraDaily?: number;
  /**
   * Give up after this many trading days.
   * Default: 10 years = 10 * tradingDaysPerYear (2520 at 252/year).
   */
  maxDays?: number;
}

export interface SeriesPoint {
  /** Trading days from today (0 = today). */
  day: number;
  /** Concentrated holding weight as a fraction. */
  weight: number;
  concentratedValue: number;
  totalValue: number;
}

export interface SimulationResult {
  /** Daily series from day 0 until target is hit or maxDays is reached. */
  series: SeriesPoint[];
  /** Current weight as a fraction. */
  currentWeight: number;
  /** Trading days until weight <= target, or null if not reached. */
  daysToTarget: number | null;
  /** Total recurring money added (all holdings) by the target day. */
  newMoneyByTarget: number | null;
}

export interface Milestone {
  /** Weight threshold as a fraction, e.g. 0.15. */
  weight: number;
  /** Trading days until weight first falls to/below it, or null. */
  day: number | null;
}

export const DEFAULT_TRADING_DAYS_PER_YEAR = 252;
/** Sane bounds: ~200 (sparse markets) to 365 (daily/crypto markets). */
export const MIN_TRADING_DAYS_PER_YEAR = 200;
export const MAX_TRADING_DAYS_PER_YEAR = 365;

/**
 * Clamp a trading-days-per-year input to a sane range. Non-finite input
 * falls back to the 252 US-market convention. Applied in the engine and
 * the UI alike, so growth compounding, years-to-target, deadline months,
 * the 10-year horizon and calendar dates all use the same basis.
 */
export function clampTradingDaysPerYear(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_TRADING_DAYS_PER_YEAR;
  return Math.min(
    MAX_TRADING_DAYS_PER_YEAR,
    Math.max(MIN_TRADING_DAYS_PER_YEAR, Math.round(n)),
  );
}

/** Default simulation horizon: exactly 10 years on the chosen basis. */
export function horizonDays(tradingDaysPerYear: number): number {
  return 10 * clampTradingDaysPerYear(tradingDaysPerYear);
}

/** Cap for any single amount; far above real portfolios, far below overflow. */
export const MAX_HOLDING_AMOUNT = 1e15;

const nonNegative = (n: number): number =>
  Number.isFinite(n) ? Math.min(MAX_HOLDING_AMOUNT, Math.max(0, n)) : 0;

/** Clamp a holding's value/recurring to 0..MAX_HOLDING_AMOUNT (non-finite -> 0). */
export function sanitizeHolding(h: Holding): Holding {
  return { ...h, value: nonNegative(h.value), daily: nonNegative(h.daily) };
}

export function sanitizeHoldings(holdings: Holding[]): Holding[] {
  return holdings.map(sanitizeHolding);
}

function dailyFactor(annual: number, tradingDaysPerYear: number): number {
  // Guard the pow domain: annual <= -1 would make (1+annual) <= 0 and a
  // fractional power of a negative base is NaN. The UI slider stops at
  // -10%/yr; this keeps the engine API total for any caller.
  const safeAnnual = Number.isFinite(annual) ? Math.max(-1, annual) : 0;
  return Math.pow(1 + safeAnnual, 1 / tradingDaysPerYear);
}

/** How an extra $/day is split across non-concentrated holdings (pre-sanitized). */
function extraSplit(holdings: Holding[], concentratedId: string, extraDaily: number): Map<string, number> {
  const split = new Map<string, number>();
  const others = holdings.filter((h) => h.id !== concentratedId);
  if (extraDaily <= 0 || others.length === 0) return split;
  const totalDaily = others.reduce((sum, h) => sum + h.daily, 0);
  for (const h of others) {
    const share = totalDaily > 0 ? h.daily / totalDaily : 1 / others.length;
    split.set(h.id, extraDaily * share);
  }
  return split;
}

export function simulate(input: SimulationInput): SimulationResult {
  const { concentratedId, targetWeight, assumptions } = input;
  const holdings = sanitizeHoldings(input.holdings);
  const tradingDaysPerYear = clampTradingDaysPerYear(assumptions.tradingDaysPerYear);
  const extraDaily = nonNegative(input.extraDaily ?? 0);
  const maxDays = Math.max(0, Math.floor(input.maxDays ?? horizonDays(tradingDaysPerYear)));

  const concentrated = holdings.find((h) => h.id === concentratedId);
  if (!concentrated) {
    throw new Error(`Concentrated holding "${concentratedId}" not found`);
  }

  const concFactor = dailyFactor(assumptions.concentratedGrowthAnnual, tradingDaysPerYear);
  const restFactor = dailyFactor(assumptions.restGrowthAnnual, tradingDaysPerYear);
  const extras = extraSplit(holdings, concentratedId, extraDaily);

  // Mutable working copy of values, keyed by holding id.
  const values = new Map(holdings.map((h) => [h.id, h.value]));
  const dailyTotal = holdings.reduce((sum, h) => sum + h.daily, 0) + extraDaily;

  const snapshot = (day: number): SeriesPoint => {
    let total = 0;
    for (const v of values.values()) total += v;
    const conc = values.get(concentratedId) ?? 0;
    return {
      day,
      weight: total > 0 ? conc / total : 0,
      concentratedValue: conc,
      totalValue: total,
    };
  };

  const series: SeriesPoint[] = [snapshot(0)];
  const currentWeight = series[0].weight;

  if (currentWeight <= targetWeight) {
    return { series, currentWeight, daysToTarget: 0, newMoneyByTarget: 0 };
  }

  let daysToTarget: number | null = null;
  for (let day = 1; day <= maxDays; day++) {
    for (const h of holdings) {
      const factor = h.id === concentratedId ? concFactor : restFactor;
      const grown = (values.get(h.id) ?? 0) * factor;
      values.set(h.id, grown + h.daily + (extras.get(h.id) ?? 0));
    }
    const point = snapshot(day);
    series.push(point);
    if (point.weight <= targetWeight) {
      daysToTarget = day;
      break;
    }
  }

  return {
    series,
    currentWeight,
    daysToTarget,
    newMoneyByTarget: daysToTarget === null ? null : dailyTotal * daysToTarget,
  };
}

/** Convenience wrapper when only the day count is needed. */
export function daysToTarget(input: SimulationInput): number | null {
  return simulate(input).daysToTarget;
}

/**
 * Days until the weight first falls to/below each threshold.
 * Thresholds at or above the current weight report day 0.
 */
export function milestones(input: SimulationInput, thresholds: number[]): Milestone[] {
  // Simulate to the smallest threshold so every crossing is in the series.
  const smallest = Math.min(...thresholds, input.targetWeight);
  const { series } = simulate({ ...input, targetWeight: smallest });
  return thresholds.map((weight) => {
    const hit = series.find((p) => p.weight <= weight);
    return { weight, day: hit ? hit.day : null };
  });
}

/**
 * Extra $/day (spread across non-concentrated holdings, on top of existing
 * recurrings) required to reach the target within `deadlineDays`.
 *
 * Returns 0 if the current plan already makes it, or null if the deadline
 * is impossible (deadline <= 0 while still above target).
 * Solved by binary search to the nearest cent.
 */
export function requiredDailyToHitByDate(input: SimulationInput, deadlineDays: number): number | null {
  const base = simulate(input);
  if (base.daysToTarget !== null && base.daysToTarget <= deadlineDays) return 0;
  if (deadlineDays <= 0) return null;

  const hits = (extra: number): boolean => {
    const result = simulate({ ...input, extraDaily: extra, maxDays: deadlineDays });
    return result.daysToTarget !== null && result.daysToTarget <= deadlineDays;
  };

  // Bracket: double until it hits. Extra money always dilutes eventually,
  // so this terminates for any positive deadline.
  let hi = 1;
  while (!hits(hi)) {
    hi *= 2;
    if (hi > 1e9) return null; // pathological input guard
  }
  let lo = 0;
  for (let i = 0; i < 60 && hi - lo > 0.005; i++) {
    const mid = (lo + hi) / 2;
    if (hits(mid)) hi = mid;
    else lo = mid;
  }
  // Round up to the cent so the quoted amount actually hits the deadline,
  // then walk back down while a cent less still hits: the binary search
  // stops within half a cent of the true threshold, so a bare ceil can
  // overquote by a cent and break the "one cent less misses" promise.
  let cents = Math.ceil(hi * 100);
  while (cents > 0 && hits((cents - 1) / 100)) cents--;
  return cents / 100;
}

/**
 * Calendar date `tradingDays` trading days after `from`, on the same
 * trading-days-per-year basis as the rest of the model: one trading day
 * spans 365.25 / tradingDaysPerYear calendar days, so N years of trading
 * days lands ~N calendar years out for any basis (252 -> 365.25 calendar
 * days/year, 365 -> day-for-day, 200 -> stretched). Pure weekend-skipping
 * would put 252 trading days only ~353 calendar days out, ignoring market
 * holidays. For sub-365 bases the result is rolled forward off a weekend,
 * since a trading day cannot land on one; at 365 (daily markets) it can.
 * This is an approximation — it does not model a specific holiday calendar.
 */
export function tradingDayToDate(
  from: Date,
  tradingDays: number,
  tradingDaysPerYear: number = DEFAULT_TRADING_DAYS_PER_YEAR,
): Date {
  const basis = clampTradingDaysPerYear(tradingDaysPerYear);
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const days = Math.max(0, tradingDays);
  if (days === 0) return date;
  date.setDate(date.getDate() + Math.round((days * 365.25) / basis));
  if (basis < MAX_TRADING_DAYS_PER_YEAR) {
    while (date.getDay() === 0 || date.getDay() === 6) {
      date.setDate(date.getDate() + 1);
    }
  }
  return date;
}
