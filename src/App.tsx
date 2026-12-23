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

  return (
    <div className="page">
      <header>
        <h1>Dilution Planner</h1>
        <p className="subtitle">
          Won't sell a concentrated position at a loss? See how daily recurring buys into everything
          else dilute it down to a target weight — and exactly when.
        </p>
        <p className="sample-note">
          Demo with fictional sample data. Edit any number — nothing leaves your browser.
        </p>
      </header>

      <section className="cards">
        <div className="card">
          <span className="card-label">Current weight</span>
          <strong>{fmtPct(result.currentWeight)}</strong>
          <span className="card-sub">
            {concentrated?.name.replace(' (sample)', '')} of {fmtMoney(totalValue)}
          </span>
        </div>
        <div className="card">
          <span className="card-label">Time to {targetPct}%</span>
          <strong>
            {result.daysToTarget === null
              ? 'Not reached'
              : result.daysToTarget === 0
                ? 'Already there'
                : `${result.daysToTarget.toLocaleString()} trading days`}
          </strong>
          <span className="card-sub">
            {result.daysToTarget === null
              ? 'within 10 years on this plan'
              : result.daysToTarget === 0
                ? 'at or below target today'
                : `≈ ${(result.daysToTarget / tradingDays).toFixed(1)} years`}
          </span>
        </div>
        <div className="card">
          <span className="card-label">Target date</span>
          <strong>{targetDate ? fmtDate(targetDate) : '—'}</strong>
          <span className="card-sub">at {fmtMoneyExact(totalDaily)}/day of recurrings</span>
        </div>
        <div className="card">
          <span className="card-label">New money added by then</span>
          <strong>{result.newMoneyByTarget !== null ? fmtMoney(result.newMoneyByTarget) : '—'}</strong>
          <span className="card-sub">across all holdings</span>
        </div>
      </section>

      <section className="panel">
        <h2>Weight over time</h2>
        <WeightChart series={result.series} targetWeight={targetPct / 100} />
      </section>

      <div className="grid">
        <section className="panel">
          <h2>Holdings</h2>
          <div className="table-wrap">
            <table className="holdings">
              <thead>
                <tr>
                  <th>Concentrated</th>
                  <th>Name</th>
                  <th>Value ($)</th>
                  <th>Recurring ($/day)</th>
                  <th>Weight</th>
                  <th />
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
                        onChange={(e) => updateHolding(h.id, { name: e.target.value })}
                      />
                    </td>
                    <td>
                      <NumberField
                        value={h.value}
                        min={0}
                        ariaLabel={`Value in dollars for ${h.name}`}
                        onCommit={(value) => updateHolding(h.id, { value })}
                      />
                    </td>
                    <td>
                      <NumberField
                        value={h.daily}
                        min={0}
                        step={0.5}
                        ariaLabel={`Recurring buy in dollars per day for ${h.name}`}
                        onCommit={(daily) => updateHolding(h.id, { daily })}
                      />
                    </td>
                    <td>{totalValue > 0 ? fmtPct(h.value / totalValue) : '—'}</td>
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
              <strong>Warning:</strong> {concentrated.name.replace(' (sample)', '')} itself gets{' '}
              {fmtMoneyExact(concentrated.daily)}/day of recurring buys. Buying the concentrated
              holding works against dilution — it can slow, stop, or reverse progress toward the
              target.
            </p>
          )}
          <button className="add" onClick={addHolding}>
            + Add holding
          </button>
        </section>

        <section className="panel">
          <h2>Assumptions</h2>
          <label className="slider-row">
            <span>Target weight: {targetPct}%</span>
            <input
              type="range"
              min={1}
              max={40}
              value={targetPct}
              onChange={(e) => setTargetPct(Number(e.target.value))}
            />
          </label>
          <label className="slider-row">
            <span>Concentrated growth: {concGrowthPct}%/yr</span>
            <input
              type="range"
              min={-10}
              max={30}
              value={concGrowthPct}
              onChange={(e) => setConcGrowthPct(Number(e.target.value))}
            />
          </label>
          <label className="slider-row">
            <span>Rest-of-portfolio growth: {restGrowthPct}%/yr</span>
            <input
              type="range"
              min={-10}
              max={30}
              value={restGrowthPct}
              onChange={(e) => setRestGrowthPct(Number(e.target.value))}
            />
          </label>
          <label className="slider-row">
            <span>
              Trading days / year ({MIN_TRADING_DAYS_PER_YEAR}–{MAX_TRADING_DAYS_PER_YEAR}; 252 = US
              stocks, 365 = daily/crypto)
            </span>
            <NumberField
              value={tradingDays}
              min={MIN_TRADING_DAYS_PER_YEAR}
              max={MAX_TRADING_DAYS_PER_YEAR}
              ariaLabel="Trading days per year"
              onCommit={setTradingDaysRaw}
            />
          </label>

          <h2 className="subhead">Milestones</h2>
          <ul className="milestones">
            {milestoneRows.map((m) => (
              <li key={m.weight}>
                <span>{fmtPct(m.weight, 0)}</span>
                <span>
                  {m.day === null
                    ? 'not reached in 10 years'
                    : m.day === 0
                      ? 'already there'
                      : `${fmtDate(tradingDayToDate(new Date(), m.day, tradingDays))} (${m.day.toLocaleString()} trading days)`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid">
        <section className="panel">
          <h2>What if you add more per day?</h2>
          <div className="table-wrap">
            <table className="scenarios">
              <thead>
                <tr>
                  <th>Extra $/day (to other holdings)</th>
                  <th>Days to {targetPct}%</th>
                  <th>Target date</th>
                  <th>New money by then</th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.extra} className={s.extra === 0 ? 'row-current' : ''}>
                    <td>{s.extra === 0 ? 'Current plan' : `+${fmtMoney(s.extra)}/day`}</td>
                    <td>{s.days === null ? 'not reached' : s.days.toLocaleString()}</td>
                    <td>
                      {s.days !== null
                        ? fmtDate(tradingDayToDate(new Date(), s.days, tradingDays))
                        : '—'}
                    </td>
                    <td>{s.newMoney !== null ? fmtMoney(s.newMoney) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <h2>Hit the target by a deadline</h2>
          <label className="slider-row">
            <span>Deadline: {fmtMonths(deadlineMonths)}</span>
            <input
              type="range"
              min={1}
              max={60}
              value={deadlineMonths}
              onChange={(e) => setDeadlineMonths(Number(e.target.value))}
            />
          </label>
          <p className="deadline-answer">
            {requiredExtra === null
              ? 'That deadline is not reachable.'
              : requiredExtra === 0
                ? `Your current plan already reaches ${targetPct}% within ${fmtMonths(deadlineMonths)}.`
                : `Add ${fmtMoneyExact(requiredExtra)}/day to the other holdings (on top of current recurrings) to reach ${targetPct}% within ${fmtMonths(deadlineMonths)}.`}
          </p>
        </section>
      </div>

      <footer>
        <p>
          Educational simulation only — not financial advice. Growth assumptions are hypothetical and
          constant; real returns vary, and dilution math does not make a concentrated position safe.
          Sample data is fictional.
        </p>
      </footer>
    </div>
  );
}
