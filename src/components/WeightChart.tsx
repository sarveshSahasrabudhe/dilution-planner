import type { SeriesPoint } from '../lib/engine';
import { niceWeightTicks } from '../lib/format';

interface Props {
  series: SeriesPoint[];
  targetWeight: number;
}

const W = 720;
const H = 300;
const PAD = { top: 20, right: 16, bottom: 32, left: 48 };

const pctLabel = (weight: number) => `${(weight * 100).toFixed(1)}%`;

/**
 * Dependency-free SVG line chart of concentrated weight over time.
 * Data-ink first: one line, hairline grid, a dashed target rule, and the
 * start/end weights labelled directly on the line instead of a legend.
 */
export default function WeightChart({ series, targetWeight }: Props) {
  if (series.length < 2) {
    return <p className="chart-empty">Already at or below target — nothing to dilute.</p>;
  }

  // Downsample to at most ~240 points for a clean path.
  const step = Math.max(1, Math.floor(series.length / 240));
  const points = series.filter((_, i) => i % step === 0 || i === series.length - 1);

  const maxDay = series[series.length - 1].day;
  const startWeight = series[0].weight;
  const endWeight = series[series.length - 1].weight;
  // Round y-axis ticks (0/10/20/30%…) instead of arbitrary fractions.
  // The axis must cover the whole series, not just the start: when the
  // concentrated holding outgrows the rest (or is itself being bought)
  // the weight rises, and an axis sized to the start would clip the
  // line and its end label clean off the chart.
  const seriesMaxWeight = Math.max(...series.map((p) => p.weight));
  const { ticks: yTicks, max: maxWeight } = niceWeightTicks(
    Math.max(seriesMaxWeight, targetWeight),
  );
  const x = (day: number) => PAD.left + (day / maxDay) * (W - PAD.left - PAD.right);
  const y = (weight: number) => PAD.top + (1 - weight / maxWeight) * (H - PAD.top - PAD.bottom);

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.day).toFixed(1)},${y(p.weight).toFixed(1)}`).join(' ');

  // Dedupe: a 1-2 day horizon would otherwise repeat labels (and keys).
  const xTicks = [...new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * maxDay)))];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Concentrated holding weight over time">
      {yTicks
        .filter((t) => t > 0)
        .map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="chart-label">
              {Number((t * 100).toFixed(1))}%
            </text>
          </g>
        ))}
      <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="chart-axis" />
      <text x={PAD.left - 8} y={y(0) + 4} textAnchor="end" className="chart-label">
        0%
      </text>
      {xTicks.map((d, i) => (
        <text
          key={d}
          x={x(d)}
          y={H - 8}
          textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
          className="chart-label"
        >
          {d === 0 ? 'today' : `${d}d`}
        </text>
      ))}
      <line
        x1={PAD.left}
        x2={W - PAD.right}
        y1={y(targetWeight)}
        y2={y(targetWeight)}
        className="chart-target"
      />
      <text x={PAD.left + 2} y={y(targetWeight) - 7} className="chart-target-label">
        target {(targetWeight * 100).toFixed(0)}%
      </text>
      <path d={path} className="chart-line" fill="none" />
      <circle cx={x(0)} cy={y(startWeight)} r={4} className="chart-dot" />
      <circle cx={x(maxDay)} cy={y(endWeight)} r={4} className="chart-dot" />
      <text x={x(0) + 10} y={y(startWeight) - 10} className="chart-annotation">
        {pctLabel(startWeight)} today
      </text>
      <text x={x(maxDay) - 10} y={y(endWeight) - 10} textAnchor="end" className="chart-annotation">
        {pctLabel(endWeight)}
      </text>
    </svg>
  );
}
