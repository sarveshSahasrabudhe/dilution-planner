/**
 * Display formatting helpers (pure, unit-tested in format.test.ts).
 *
 * Money rule from QE: per-day amounts are shown to the cent — the deadline
 * solver's answer must be followable exactly ($83.34, not $83; $0.18, not
 * $0), and a $28.50/day recurring total must not display as $29. Whole
 * dollars are only for large accumulated totals, where cents are noise.
 */

/** Whole dollars, for large totals (portfolio value, new money added). */
export const fmtMoney = (n: number): string =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** Exact cents, for per-day amounts the user acts on. */
export const fmtMoneyExact = (n: number): string =>
  n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const fmtPct = (f: number, digits = 1): string => `${(f * 100).toFixed(digits)}%`;

export const fmtDate = (d: Date): string =>
  d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "1 month" / "12 months" — never "1 months". */
export const fmtMonths = (months: number): string =>
  `${months} month${months === 1 ? '' : 's'}`;

/**
 * Nice round y-axis ticks (as weight fractions) covering [0, maxWeight]:
 * picks the smallest step from a 1/2/2.5/5 ladder that keeps <= 5 intervals,
 * and returns the axis maximum rounded up to a whole step.
 */
export function niceWeightTicks(maxWeight: number): { ticks: number[]; max: number } {
  const steps = [0.01, 0.02, 0.025, 0.05, 0.1, 0.2, 0.25, 0.5];
  const step = steps.find((s) => maxWeight / s <= 5) ?? 0.5;
  let intervals = Math.max(1, Math.ceil(maxWeight / step));
  // Keep a little headroom when the max lands exactly on the top tick,
  // but never past 100% — a weight cannot exceed it, and a 120% tick
  // would be nonsense on the axis.
  if (intervals * step <= maxWeight + 1e-9) intervals++;
  intervals = Math.min(intervals, Math.floor(1 / step + 1e-9));
  const ticks = Array.from({ length: intervals + 1 }, (_, i) =>
    Number((i * step).toFixed(10)),
  );
  return { ticks, max: intervals * step };
}
