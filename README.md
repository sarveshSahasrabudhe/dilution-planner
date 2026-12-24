# Dilution Planner

**You won't sell a concentrated position at a loss. How long until buying
everything else makes it small?**

**[Live demo →](https://sarveshsahasrabudhe.github.io/dilution-planner/)**
(fictional sample portfolio, one holding at 28%; edit any number — it all
runs in your browser)

Every rebalancing tool assumes you will sell. Plenty of investors won't:
one holding is 25–30% of the portfolio, often down from its peak, and
selling means locking in a loss they refuse to take. So the position
stays, and the only lever left is new money — daily recurring buys into
*everything else*, slowly shrinking the concentrated holding's weight.
Nobody shows that math. Dilution Planner does, exactly:

- **When** does the position fall to 15%? 10%? 5%? (exact dates, not
  vibes)
- **How much new money** will you have added by then?
- **What if** you add $10 / $25 / $50 more per day?
- **Deadline solver:** how much extra per day — to the cent — hits your
  target within N months? (One cent less misses; the test suite proves
  it.)
- **How much can the date move** under volatile returns? A Python Monte
  Carlo gives the median / p10 / p90 range instead of one false-precision
  date.

> Educational simulation only — not financial advice. Growth assumptions
> are hypothetical; real returns vary, and dilution math does not make a
> concentrated position safe. The demo ships with fictional sample data.

## What it does

- Editable holdings table — name, value, recurring $/day; pick which
  holding is the concentrated one (and get warned if your recurrings are
  buying it too, which works against dilution)
- Target weight, separate growth assumptions for the concentrated
  holding vs. the rest, trading days per year (252 = US stocks,
  365 = daily/crypto)
- Headline answer up top: current weight, trading days / years to
  target, target date, total new money added by then
- Weight-over-time chart with the target line and start/end weights
  labelled directly (hand-rolled SVG, no chart library)
- Milestone dates (25% / 20% / 15% / 10% / 5%), scenario table
  (current plan vs. +$10 / +$25 / +$50 per day), and the deadline solver
- Everything client-side: no accounts, no tracking, no external
  requests, no data leaves the browser

## Testing evidence

- **TypeScript: 41 Vitest tests, all passing.** Hand-computed reference
  portfolio ($3,000 concentrated / $7,000 rest, $100/day, zero growth):
  20% at day 50, 15% at day 100, 10% at day 200, $20,000 new money.
  Plus: already-at-target, unreachable target (recurrings only buy the
  concentrated holding), deadline-solver accuracy (solved amount hits,
  one cent less misses), growth-differential direction, weekend-skipping
  date conversion, and QE regression coverage: trading-days clamp
  (100000 → 365) with the 10-year horizon scaling to the chosen basis,
  negative value/recurring clamping, date conversion on 200/252/365
  bases, and cent-exact per-day money formatting. A 2026-12-24 QE pass
  added: deadline solver quoting the *minimal* cent (a constructed case
  where a bare ceil overquoted by 1¢), absurd-amount capping (1e308
  cannot overflow to a NaN weight), growth at/below −100%/yr, and chart
  axis ticks covering a rising weight without passing 100%.
- **Python: 10 unittest tests, all passing.** Includes the cross-engine
  check: Monte Carlo at zero volatility reproduces the TypeScript
  engine's exact 200-day answer on the shared reference case, plus seed
  reproducibility, percentile interpolation, distribution ordering, and
  input validation (zero/negative totals, mean ≤ −100%, zero trading
  days raise a clear error instead of crashing).

## Architecture: TypeScript + Python, each where it earns its place

| Layer | Tech | Why |
|---|---|---|
| Interactive planner | TypeScript + React + Vite | Typed, instant-feedback UI; builds to a static site that hosts free on GitHub Pages |
| Deterministic engine | Pure TypeScript (`src/lib/engine.ts`) | No React/DOM imports; every result is a pure function, so it is exhaustively unit-testable with hand-computed cases |
| Stochastic analysis | Python 3, stdlib only (`python/monte_carlo.py`) | Monte Carlo distribution of days-to-target (median / p10 / p90). Python is the natural home for numerical work and a future FastAPI / MCP-server layer; stdlib-only means zero install friction |
| Tests | Vitest (TS) + unittest (Python) | Both suites share the same hand-computed reference case, and the Python suite proves the two engines agree exactly at zero volatility |

### The model

Time advances in trading days. Each day, in order:

1. **Growth** — the concentrated holding compounds at its assumed annual
   rate, everything else at the "rest" rate. Annual → daily factor:
   `(1 + annual) ^ (1 / tradingDaysPerYear)`.
2. **Contributions** — each holding receives its daily recurring buy.
   Extra scenario money is spread across the non-concentrated holdings.

The deadline solver binary-searches the extra $/day to the nearest cent,
and the UI displays per-day amounts to the cent so the quoted answer can
be followed exactly. Holding values/recurrings are clamped to
0–$10¹⁵ in both UI and engine, so absurd inputs cannot overflow.
Trading days per year are clamped to 200–365
(252 = US stocks, 365 = daily/crypto markets); the simulation horizon is
exactly 10 years on that basis (10 × trading days/year), and calendar
dates use the same basis — one trading day spans 365.25 ÷ trading-days
calendar days, rolled forward off weekends below 365/year (an
approximation; no specific holiday calendar is modelled).

The Monte Carlo module replaces constant growth with daily lognormal
returns calibrated to assumed annual mean/volatility per side.

### Honest limitations

- Constant growth is a planning fiction. The deterministic date is
  "if growth were this, the date would be that" — the Monte Carlo range
  is the more honest answer, and even it assumes lognormal returns with
  no correlation between the two sides.
- Dates use a trading-day approximation, not a real market calendar.
- Dilution reduces weight; it does not reduce the risk of the position
  itself while you wait, and it requires actually sustaining the
  recurrings for years.

## Run it

```bash
npm install
npm run dev        # interactive demo at http://localhost:5173
npm test           # Vitest engine tests
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build locally
```

Python Monte Carlo (no dependencies):

```bash
cd python
python3 -m monte_carlo                 # fictional sample inputs
python3 -m monte_carlo --rest-daily 50 --target 0.05 --paths 5000
python3 -m unittest -v                 # Python tests
```

Sample Monte Carlo output (sample portfolio, 28% → 10%, $28/day,
8% mean growth both sides, 35% vs 16% volatility, 500 paths):

```
reached target  : 94.4% within 2520 trading days
median          : 630 trading days
p10 (lucky)     : 320 trading days
p90 (unlucky)   : 1389 trading days
```

The deterministic planner gives one date; the distribution shows how
much that date can move — that gap is the honest answer.

## Hosting

Live on GitHub Pages at
<https://sarveshsahasrabudhe.github.io/dilution-planner/>, deployed by
GitHub Actions on push. The build is fully static (`base: './'` in
`vite.config.ts`), so it also drops onto Vercel/Netlify with zero config
(framework preset "Vite", build `npm run build`, output `dist`).

## Roadmap

- [ ] Monte Carlo panel in the UI (port the Python model to a Web Worker,
      or serve it from a small FastAPI endpoint)
- [ ] CSV import of holdings (manual entry only — no credential scraping)
- [ ] Shareable scenario links (state encoded in the URL)
- [ ] MCP server exposing the planner + Monte Carlo as agent tools
- [ ] Correlated returns and fat-tailed distributions in the Monte Carlo

## License

[MIT](LICENSE) © 2026 Sarvesh Sahasrabudhe
