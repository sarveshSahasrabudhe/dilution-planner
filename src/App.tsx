import { useEffect, useMemo, useState } from 'react';
import WeightChart from './components/WeightChart';
import {
  clampTradingDaysPerYear,
  MAX_TRADING_DAYS_PER_YEAR,
  milestones,
  MIN_TRADING_DAYS_PER_YEAR,
  requiredDailyToHitByDate,
  sanitizeHolding,
  simulate,
  tradingDayToDate,
  type Holding,
  type SimulationInput,
} from './lib/engine';
import { fmtDate, fmtMoney, fmtMoneyExact, fmtMonths, fmtPct } from './lib/format';

/** Fictional sample portfolio — invented names and amounts, for demo only. */
const SAMPLE: Holding[] = [
  { id: 'nova', name: 'Nova Robotics (sample)', value: 4200, daily: 0 },
  { id: 'broad', name: 'Broad Market ETF (sample)', value: 5200, daily: 15 },
  { id: 'dividend', name: 'Dividend ETF (sample)', value: 2600, daily: 5 },
  { id: 'intl', name: 'International ETF (sample)', value: 1800, daily: 5 },
  { id: 'bond', name: 'Bond ETF (sample)', value: 1200, daily: 3 },
];

let nextId = 100;

interface NumberFieldProps {
  /** Sanitized value used in calculations (already clamped by the parent). */
  value: number;
  /** Called with the raw parsed number; empty/invalid input commits 0. */
  onCommit: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel: string;
}

/**
 * Number input that can actually be cleared while typing (QE m1): the
 * draft text is local state, so "" or "28." stay in the field instead of
 * snapping to 0/252. Calculations use the committed (parent-clamped)
 * value — empty counts as 0 — and on blur the field re-syncs to that
 * clamped value, so negatives and out-of-range entries visibly correct
 * themselves instead of disagreeing with the totals (QE M2/M3).
 */
function NumberField({ value, onCommit, min, max, step, ariaLabel }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  return (
    <input
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = Number.parseFloat(e.target.value);
        onCommit(Number.isFinite(parsed) ? parsed : 0);
      }}
    />
  );
}

export default function App() {
  const [holdings, setHoldings] = useState<Holding[]>(SAMPLE);
  const [concentratedId, setConcentratedId] = useState('nova');
  const [targetPct, setTargetPct] = useState(10);
  const [concGrowthPct, setConcGrowthPct] = useState(8);
  const [restGrowthPct, setRestGrowthPct] = useState(8);
  // Raw as typed; every calculation/display uses the clamped basis below.
  const [tradingDaysRaw, setTradingDaysRaw] = useState(252);
  const [deadlineMonths, setDeadlineMonths] = useState(12);

  const tradingDays = clampTradingDaysPerYear(tradingDaysRaw);

  const input: SimulationInput = useMemo(
    () => ({
      holdings,
      concentratedId,
      targetWeight: targetPct / 100,
      assumptions: {
        concentratedGrowthAnnual: concGrowthPct / 100,
        restGrowthAnnual: restGrowthPct / 100,
        tradingDaysPerYear: tradingDays,
      },
    }),
    [holdings, concentratedId, targetPct, concGrowthPct, restGrowthPct, tradingDays],
  );

  const result = useMemo(() => simulate(input), [input]);
  // Holdings state is sanitized on every edit, so totals/weights/cards
  // always agree with the engine (which sanitizes again defensively).
  const totalValue = holdings.reduce((s, h) => s + h.value, 0);
  const totalDaily = holdings.reduce((s, h) => s + h.daily, 0);
  const concentrated = holdings.find((h) => h.id === concentratedId);

  const milestoneRows = useMemo(() => {
    const thresholds = [0.25, 0.2, 0.15, 0.1, 0.05].filter((t) => t < result.currentWeight);
    const all = [...new Set([...thresholds, targetPct / 100])].sort((a, b) => b - a);
    return milestones(input, all);
  }, [input, result.currentWeight, targetPct]);

  const scenarios = useMemo(
    () =>
      [0, 10, 25, 50].map((extra) => {
        const r = simulate({ ...input, extraDaily: extra });
        return { extra, days: r.daysToTarget, newMoney: r.newMoneyByTarget };
      }),
    [input],
  );

  const deadlineDays = Math.round((deadlineMonths / 12) * tradingDays);
  const requiredExtra = useMemo(
    () => requiredDailyToHitByDate(input, deadlineDays),
    [input, deadlineDays],
  );

  const updateHolding = (id: string, patch: Partial<Holding>) =>
    setHoldings((hs) =>
      hs.map((h) => (h.id === id ? sanitizeHolding({ ...h, ...patch }) : h)),
    );

  const addHolding = () =>
    setHoldings((hs) => [...hs, { id: `h${nextId++}`, name: 'New holding', value: 1000, daily: 0 }]);

  const removeHolding = (id: string) => {
    if (id === concentratedId || holdings.length <= 2) return;
    setHoldings((hs) => hs.filter((h) => h.id !== id));
  };

  const targetDate =
    result.daysToTarget !== null
      ? tradingDayToDate(new Date(), result.daysToTarget, tradingDays)
      : null;


  const concentratedName =
    concentrated?.name.replace(' (sample)', '').trim() || 'the concentrated holding';

  return (
    <div className="page">
      <header className="masthead">
        <div className="kicker-row" aria-hidden="true">
          <span>Portfolio arithmetic</span>
          <span>No selling required</span>
        </div>
        <h1>Dilution Planner</h1>
        <p className="standfirst">
          You won&rsquo;t sell a concentrated position at a loss.{' '}
          <em>How long until buying everything else makes it small?</em>
        </p>
        <p className="dek">
          Most rebalancing advice starts with &ldquo;just sell.&rdquo; This planner starts from the
          opposite constraint — the concentrated holding stays untouched — and works out how daily
          recurring buys into the rest of the portfolio shrink its weight: the exact date it reaches
          your target, the new money added by then, and the extra per day a deadline would take.
        </p>
        <p className="sample-note">
          <span className="sample-tag">Sample data</span> Fictional portfolio, invented names and
          amounts. Edit any number — everything recalculates in your browser, and nothing leaves it.
        </p>
      </header>

      <section className="answer" aria-label="Headline answer">
        <div className="stat">
          <span className="stat-label">Current weight</span>
          <strong>{fmtPct(result.currentWeight)}</strong>
          <span className="stat-sub">
            {concentratedName} of {fmtMoney(totalValue)}
          </span>
        </div>
        <div className="stat stat-accent">
          <span className="stat-label">Time to {targetPct}%</span>
          <strong>
            {result.daysToTarget === null
              ? 'Not reached'
              : result.daysToTarget === 0
                ? 'Already there'
                : (
                  <>
                    {result.daysToTarget.toLocaleString()}{' '}
                    <span className="stat-unit">trading day{result.daysToTarget === 1 ? '' : 's'}</span>
                  </>
                )}
          </strong>
          <span className="stat-sub">
            {result.daysToTarget === null
              ? 'within 10 years on this plan'
              : result.daysToTarget === 0
                ? 'at or below target today'
                : `≈ ${(result.daysToTarget / tradingDays).toFixed(1)} years of buying the rest`}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Target date</span>
          <strong>{targetDate ? fmtDate(targetDate) : '—'}</strong>
          <span className="stat-sub">at {fmtMoneyExact(totalDaily)}/day of recurrings</span>
        </div>
        <div className="stat">
          <span className="stat-label">New money by then</span>
          <strong>{result.newMoneyByTarget !== null ? fmtMoney(result.newMoneyByTarget) : '—'}</strong>
          <span className="stat-sub">added across all holdings</span>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <span className="section-num" aria-hidden="true">01</span>
          <div>
            <h2>The weight, over time</h2>
            <p className="section-note">
              {concentratedName}&rsquo;s share of the portfolio under the current recurrings and
              growth assumptions. The dashed rule is your {targetPct}% target — where the line
              crosses it is the date above.
            </p>
          </div>
        </div>
        <figure className="chart-figure">
          <WeightChart series={result.series} targetWeight={targetPct / 100} />
          <figcaption>
            Concentrated weight by trading day. Assumes constant growth; real returns will move
            this line around.
          </figcaption>
        </figure>
      </section>

      <div className="grid">
        <section className="section">
          <div className="section-head">
            <span className="section-num" aria-hidden="true">02</span>
            <div>
              <h2>Holdings</h2>
              <p className="section-note">
                Mark the concentrated holding, then edit values and daily recurrings. Every figure
                on this page follows.
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="holdings">
              <colgroup>
                <col className="col-pick" />
                <col className="col-name" />
                <col className="col-value" />
                <col className="col-daily" />
                <col className="col-weight" />
                <col className="col-remove" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Pick</th>
                  <th scope="col">Holding</th>
                  <th scope="col" className="num">Value $</th>
                  <th scope="col" className="num">$/day</th>
                  <th scope="col" className="num">Weight</th>
                  <th scope="col">
                    <span className="visually-hidden">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {holdings.map((h) => (
                  <tr key={h.id} className={h.id === concentratedId ? 'row-concentrated' : ''}>
                    <td>
                      <input
                        type="radio"
                        name="concentrated"
                        checked={h.id === concentratedId}
                        onChange={() => setConcentratedId(h.id)}
                        aria-label={`Mark ${h.name} as concentrated`}
                      />
                    </td>
                    <td>
                      <input
                        className="name-input"
                        value={h.name}
                        aria-label={`Holding name (${h.name})`}
                        title={h.name}
                        onChange={(e) => updateHolding(h.id, { name: e.target.value })}
                      />
                    </td>
                    <td className="num">
                      <NumberField
                        value={h.value}
                        min={0}
                        ariaLabel={`Value in dollars for ${h.name}`}
                        onCommit={(value) => updateHolding(h.id, { value })}
                      />
                    </td>
                    <td className="num">
                      <NumberField
                        value={h.daily}
                        min={0}
                        step={0.5}
                        ariaLabel={`Recurring buy in dollars per day for ${h.name}`}
                        onCommit={(daily) => updateHolding(h.id, { daily })}
                      />
                    </td>
                    <td className="num weight-cell">
                      {totalValue > 0 ? fmtPct(h.value / totalValue) : '—'}
                    </td>
                    <td>
                      <button
                        className="remove"
                        onClick={() => removeHolding(h.id)}
                        disabled={h.id === concentratedId || holdings.length <= 2}
                        aria-label={`Remove ${h.name}`}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {concentrated && concentrated.daily > 0 && (
            <p className="warning" role="note">
              <strong>Warning</strong> {concentratedName} itself gets{' '}
              {fmtMoneyExact(concentrated.daily)}/day of recurring buys. Buying the concentrated
              holding works against dilution — it can slow, stop, or reverse progress toward the
              target.
            </p>
          )}
          <button className="add" onClick={addHolding}>
            Add a holding
          </button>
        </section>

        <section className="section">
          <div className="section-head">
            <span className="section-num" aria-hidden="true">03</span>
            <div>
              <h2>Assumptions</h2>
              <p className="section-note">
                Hypothetical and constant — the honest way to read them is as &ldquo;if growth
                were this, the date would be that.&rdquo;
              </p>
            </div>
          </div>
          <label className="slider-row">
            <span className="slider-head">
              <span>Target weight</span>
              <output>{targetPct}%</output>
            </span>
            <input
              type="range"
              min={1}
              max={40}
              value={targetPct}
              aria-label="Target weight percent"
              onChange={(e) => setTargetPct(Number(e.target.value))}
            />
          </label>
          <label className="slider-row">
            <span className="slider-head">
              <span>Concentrated growth</span>
              <output>{concGrowthPct}%/yr</output>
            </span>
            <input
              type="range"
              min={-10}
              max={30}
              value={concGrowthPct}
              aria-label="Concentrated growth percent per year"
              onChange={(e) => setConcGrowthPct(Number(e.target.value))}
            />
          </label>
          <label className="slider-row">
            <span className="slider-head">
              <span>Rest-of-portfolio growth</span>
              <output>{restGrowthPct}%/yr</output>
            </span>
            <input
              type="range"
              min={-10}
              max={30}
              value={restGrowthPct}
              aria-label="Rest-of-portfolio growth percent per year"
              onChange={(e) => setRestGrowthPct(Number(e.target.value))}
            />
          </label>
          <label className="slider-row trading-days">
            <span className="slider-head">
              <span>Trading days / year</span>
              <NumberField
                value={tradingDays}
                min={MIN_TRADING_DAYS_PER_YEAR}
                max={MAX_TRADING_DAYS_PER_YEAR}
                ariaLabel="Trading days per year"
                onCommit={setTradingDaysRaw}
              />
            </span>
            <span className="field-hint">
              {MIN_TRADING_DAYS_PER_YEAR}–{MAX_TRADING_DAYS_PER_YEAR}; 252 = US stocks, 365 =
              daily/crypto
            </span>
          </label>

          <h3 className="subhead">Milestones</h3>
          <ul className="milestones">
            {milestoneRows.map((m) => (
              <li key={m.weight} className={m.weight === targetPct / 100 ? 'is-target' : ''}>
                <span className="milestone-weight">
                  {fmtPct(m.weight, 0)}
                  {m.weight === targetPct / 100 && <span className="target-tag">target</span>}
                </span>
                <span className="milestone-date">
                  {m.day === null
                    ? 'not reached in 10 years'
                    : m.day === 0
                      ? 'already there'
                      : `${fmtDate(tradingDayToDate(new Date(), m.day, tradingDays))} · ${m.day.toLocaleString()} trading day${m.day === 1 ? '' : 's'}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid">
        <section className="section">
          <div className="section-head">
            <span className="section-num" aria-hidden="true">04</span>
            <div>
              <h2>What if you add more per day?</h2>
              <p className="section-note">
                Extra money goes to the other holdings only — never to {concentratedName}.
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="scenarios">
              <colgroup>
                <col className="col-extra" />
                <col className="col-days" />
                <col className="col-date" />
                <col className="col-money" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Extra $/day</th>
                  <th scope="col" className="num">Days to {targetPct}%</th>
                  <th scope="col" className="num">Target date</th>
                  <th scope="col" className="num">New money</th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.extra} className={s.extra === 0 ? 'row-current' : ''}>
                    <td>{s.extra === 0 ? 'Current plan' : `+${fmtMoney(s.extra)}/day`}</td>
                    <td className="num">{s.days === null ? 'not reached' : s.days.toLocaleString()}</td>
                    <td className="num">
                      {s.days !== null
                        ? fmtDate(tradingDayToDate(new Date(), s.days, tradingDays))
                        : '—'}
                    </td>
                    <td className="num">{s.newMoney !== null ? fmtMoney(s.newMoney) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <span className="section-num" aria-hidden="true">05</span>
            <div>
              <h2>Hit the target by a deadline</h2>
              <p className="section-note">
                Solved to the cent: the amount below reaches {targetPct}% in time, and one cent
                less per day does not.
              </p>
            </div>
          </div>
          <label className="slider-row">
            <span className="slider-head">
              <span>Deadline</span>
              <output>{fmtMonths(deadlineMonths)}</output>
            </span>
            <input
              type="range"
              min={1}
              max={60}
              value={deadlineMonths}
              aria-label="Deadline in months"
              onChange={(e) => setDeadlineMonths(Number(e.target.value))}
            />
          </label>
          {requiredExtra !== null && requiredExtra > 0 ? (
            <p className="deadline-answer">
              <span className="deadline-figure">
                {fmtMoneyExact(requiredExtra)}
                <span className="deadline-unit">/day extra</span>
              </span>
              <span className="deadline-text">
                on top of current recurrings, into the other holdings, to reach {targetPct}% within{' '}
                {fmtMonths(deadlineMonths)}.
              </span>
            </p>
          ) : (
            <p className="deadline-answer deadline-text-only">
              {requiredExtra === null
                ? 'That deadline is not reachable.'
                : `Your current plan already reaches ${targetPct}% within ${fmtMonths(deadlineMonths)}.`}
            </p>
          )}
        </section>
      </div>

      <footer>
        <p>
          Educational simulation only — not financial advice. Growth assumptions are hypothetical and
          constant; real returns vary, and dilution math does not make a concentrated position safe.
          Sample data is fictional.
        </p>
        <p className="colophon">Dilution Planner · MIT licensed · Runs entirely in your browser</p>
      </footer>
    </div>
  );
}
