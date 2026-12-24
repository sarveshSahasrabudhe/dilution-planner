"""Tests for monte_carlo. Runnable with plain unittest (no pip installs):

    cd python && python3 -m unittest -v

pytest can also run these unchanged if available.
"""

import unittest

from monte_carlo import MonteCarloInput, percentile, run_monte_carlo


class TestPercentile(unittest.TestCase):
    def test_endpoints_and_median(self):
        values = [0.0, 10.0, 20.0, 30.0, 40.0]
        self.assertEqual(percentile(values, 0), 0.0)
        self.assertEqual(percentile(values, 50), 20.0)
        self.assertEqual(percentile(values, 100), 40.0)

    def test_interpolation(self):
        self.assertAlmostEqual(percentile([0.0, 100.0], 10), 10.0)
        self.assertAlmostEqual(percentile([0.0, 100.0], 90), 90.0)

    def test_single_value(self):
        self.assertEqual(percentile([7.0], 90), 7.0)


class TestMonteCarlo(unittest.TestCase):
    def test_zero_volatility_matches_deterministic_engine(self):
        # Same hand-computed case as the TypeScript tests:
        # $3,000 concentrated / $7,000 rest, $100/day to rest, no growth.
        # weight = 3000 / (10000 + 100d) <= 10%  ->  d = 200 exactly.
        result = run_monte_carlo(
            MonteCarloInput(
                concentrated_value=3000,
                rest_value=7000,
                rest_daily=100,
                target_weight=0.10,
                concentrated_mean_annual=0.0,
                concentrated_vol_annual=0.0,
                rest_mean_annual=0.0,
                rest_vol_annual=0.0,
                paths=50,
                seed=1,
            )
        )
        self.assertEqual(result.success_rate, 1.0)
        self.assertEqual(result.median_days, 200)
        self.assertEqual(result.p10_days, 200)
        self.assertEqual(result.p90_days, 200)

    def test_seed_reproducibility(self):
        inp = MonteCarloInput(
            concentrated_value=4200, rest_value=10800, rest_daily=28,
            paths=200, seed=123,
        )
        self.assertEqual(run_monte_carlo(inp), run_monte_carlo(inp))

    def test_already_at_target(self):
        result = run_monte_carlo(
            MonteCarloInput(concentrated_value=500, rest_value=9500, paths=20, seed=1)
        )
        self.assertEqual(result.success_rate, 1.0)
        self.assertEqual(result.median_days, 0)

    def test_more_daily_money_dilutes_faster(self):
        base = dict(concentrated_value=4200, rest_value=10800, paths=300, seed=7)
        slow = run_monte_carlo(MonteCarloInput(rest_daily=10, **base))
        fast = run_monte_carlo(MonteCarloInput(rest_daily=60, **base))
        self.assertIsNotNone(slow.median_days)
        self.assertIsNotNone(fast.median_days)
        self.assertLess(fast.median_days, slow.median_days)

    def test_distribution_ordering_and_bounds(self):
        result = run_monte_carlo(
            MonteCarloInput(
                concentrated_value=4200, rest_value=10800, rest_daily=28,
                paths=500, seed=42,
            )
        )
        self.assertGreater(result.success_rate, 0.9)
        self.assertLessEqual(result.success_rate, 1.0)
        self.assertLessEqual(result.p10_days, result.median_days)
        self.assertLessEqual(result.median_days, result.p90_days)

    def test_unreachable_when_only_concentrated_gets_contributions(self):
        result = run_monte_carlo(
            MonteCarloInput(
                concentrated_value=3000, rest_value=7000,
                concentrated_daily=100, rest_daily=0,
                concentrated_mean_annual=0.0, concentrated_vol_annual=0.0,
                rest_mean_annual=0.0, rest_vol_annual=0.0,
                max_days=500, paths=20, seed=1,
            )
        )
        self.assertEqual(result.success_rate, 0.0)
        self.assertIsNone(result.median_days)


class TestInputValidation(unittest.TestCase):
    """QE 2026-12-24: invalid inputs raise ValueError, not crashes/nonsense."""

    def test_invalid_inputs_raise_value_error(self):
        cases = [
            dict(concentrated_value=0, rest_value=0),  # was ZeroDivisionError
            dict(concentrated_value=-100, rest_value=1000),  # was "already there"
            dict(concentrated_value=500, rest_value=1000,
                 concentrated_mean_annual=-1.5),  # was math domain error
            dict(concentrated_value=500, rest_value=1000,
                 concentrated_vol_annual=-0.5),
            dict(concentrated_value=500, rest_value=1000,
                 trading_days_per_year=0),  # was ZeroDivisionError
            dict(concentrated_value=500, rest_value=1000, target_weight=0),
            dict(concentrated_value=500, rest_value=1000, paths=0),
        ]
        for kwargs in cases:
            with self.subTest(kwargs=kwargs):
                with self.assertRaises(ValueError):
                    run_monte_carlo(MonteCarloInput(**kwargs))


if __name__ == "__main__":
    unittest.main()
