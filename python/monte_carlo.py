"""Monte Carlo dilution simulation.

The TypeScript engine answers the deterministic question: "if both sides
grow at exactly X%/yr, when does the concentrated weight hit target?"
This module answers the stochastic one: "given volatile returns, what is
the *distribution* of days-to-target — median, p10 (lucky), p90 (unlucky)?"

Stdlib only (random, statistics, dataclasses, math, argparse) so it runs
anywhere Python 3.10+ runs, with no pip installs. Returns are modelled as
daily lognormal steps calibrated to an assumed annual mean and volatility
for the concentrated holding and for the rest of the portfolio, drawn
independently. Contributions are added after each day's growth, matching
the TypeScript engine's ordering — with volatility = 0 the two engines
agree exactly (covered by tests).

Educational simulation only — not financial advice.
"""

from __future__ import annotations

import argparse
import math
import random
import statistics
from dataclasses import dataclass


@dataclass(frozen=True)
class MonteCarloInput:
    concentrated_value: float
    rest_value: float
    concentrated_daily: float = 0.0
    rest_daily: float = 0.0
    target_weight: float = 0.10
    concentrated_mean_annual: float = 0.08
    concentrated_vol_annual: float = 0.35
    rest_mean_annual: float = 0.08
    rest_vol_annual: float = 0.16
    trading_days_per_year: int = 252
    max_days: int = 2520
    paths: int = 2000
    seed: int | None = 42


@dataclass(frozen=True)
class MonteCarloResult:
    paths: int
    success_rate: float  # fraction of paths reaching target within max_days
    median_days: float | None
    p10_days: float | None
    p90_days: float | None
    mean_days: float | None


def _daily_log_params(mean_annual: float, vol_annual: float, trading_days: int) -> tuple[float, float]:
    """(mu, sigma) for daily log returns matching the annual mean/vol."""
    sigma_daily = vol_annual / math.sqrt(trading_days)
    mu_daily = math.log1p(mean_annual) / trading_days - 0.5 * sigma_daily**2
    return mu_daily, sigma_daily


def _simulate_path(inp: MonteCarloInput, rng: random.Random) -> int | None:
    conc = inp.concentrated_value
    rest = inp.rest_value
    if conc / (conc + rest) <= inp.target_weight:
        return 0
    mu_c, sig_c = _daily_log_params(
        inp.concentrated_mean_annual, inp.concentrated_vol_annual, inp.trading_days_per_year
    )
    mu_r, sig_r = _daily_log_params(
        inp.rest_mean_annual, inp.rest_vol_annual, inp.trading_days_per_year
    )
    for day in range(1, inp.max_days + 1):
        conc = conc * math.exp(rng.gauss(mu_c, sig_c)) + inp.concentrated_daily
        rest = rest * math.exp(rng.gauss(mu_r, sig_r)) + inp.rest_daily
        if conc / (conc + rest) <= inp.target_weight:
            return day
    return None


def percentile(sorted_values: list[float], pct: float) -> float:
    """Linear-interpolation percentile of a pre-sorted list, pct in [0, 100]."""
    if not sorted_values:
        raise ValueError("percentile of empty list")
    if len(sorted_values) == 1:
        return float(sorted_values[0])
    rank = (pct / 100) * (len(sorted_values) - 1)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return float(sorted_values[int(rank)])
    frac = rank - low
    return sorted_values[low] * (1 - frac) + sorted_values[high] * frac


def run_monte_carlo(inp: MonteCarloInput) -> MonteCarloResult:
    rng = random.Random(inp.seed)
    outcomes = [_simulate_path(inp, rng) for _ in range(inp.paths)]
    successes = sorted(d for d in outcomes if d is not None)
    if not successes:
        return MonteCarloResult(
            paths=inp.paths, success_rate=0.0,
            median_days=None, p10_days=None, p90_days=None, mean_days=None,
        )
    return MonteCarloResult(
        paths=inp.paths,
        success_rate=len(successes) / inp.paths,
        median_days=statistics.median(successes),
        p10_days=percentile(successes, 10),
        p90_days=percentile(successes, 90),
        mean_days=statistics.fmean(successes),
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Monte Carlo days-to-target for diluting a concentrated position."
    )
    parser.add_argument("--concentrated-value", type=float, default=4200.0)
    parser.add_argument("--rest-value", type=float, default=10800.0)
    parser.add_argument("--concentrated-daily", type=float, default=0.0)
    parser.add_argument("--rest-daily", type=float, default=28.0)
    parser.add_argument("--target", type=float, default=0.10, help="target weight, e.g. 0.10")
    parser.add_argument("--concentrated-mean", type=float, default=0.08)
    parser.add_argument("--concentrated-vol", type=float, default=0.35)
    parser.add_argument("--rest-mean", type=float, default=0.08)
    parser.add_argument("--rest-vol", type=float, default=0.16)
    parser.add_argument("--paths", type=int, default=2000)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    inp = MonteCarloInput(
        concentrated_value=args.concentrated_value,
        rest_value=args.rest_value,
        concentrated_daily=args.concentrated_daily,
        rest_daily=args.rest_daily,
        target_weight=args.target,
        concentrated_mean_annual=args.concentrated_mean,
        concentrated_vol_annual=args.concentrated_vol,
        rest_mean_annual=args.rest_mean,
        rest_vol_annual=args.rest_vol,
        paths=args.paths,
        seed=args.seed,
    )
    result = run_monte_carlo(inp)
    print("Dilution Planner — Monte Carlo (fictional sample inputs by default)")
    print(f"  paths simulated : {result.paths}")
    print(f"  reached target  : {result.success_rate:.1%} within {inp.max_days} trading days")
    if result.median_days is not None:
        print(f"  median          : {result.median_days:.0f} trading days")
        print(f"  p10 (lucky)     : {result.p10_days:.0f} trading days")
        print(f"  p90 (unlucky)   : {result.p90_days:.0f} trading days")
        print(f"  mean            : {result.mean_days:.0f} trading days")
    print("Educational simulation only — not financial advice.")


if __name__ == "__main__":
    main()
