import type { SeriesPoint } from '../lib/engine';
import { niceWeightTicks } from '../lib/format';

interface Props {
  series: SeriesPoint[];
  targetWeight: number;
}

const W = 720;
const H = 300;
const PAD = { top: 16, right: 16, bottom: 32, left: 48 };

/** Dependency-free SVG line chart of concentrated weight over time. */
export default function WeightChart({ series, targetWeight }: Props) {
  if (series.length < 2) {
    return <p className="chart-empty">Already at or below target — nothing to dilute.</p>;
  }

  // Downsample to at most ~240 points for a clean path.
  const step = Math.max(1, Math.floor(series.length / 240));
  const points = series.filter((_, i) => i % step === 0 || i === series.length - 1);

  const maxDay = series[series.length - 1].day;
  // Round y-axis ticks (0/10/20/30%…) instead of arbitrary fractions.
  const { ticks: yTicks, max: maxWeight } = niceWeightTicks(
    Math.max(series[0].weight, targetWeight),
  );
  const x = (day: number) => PAD.left + (day / maxDay) * (W - PAD.left - PAD.right);
  const y = (weight: number) => PAD.top + (1 - weight / maxWeight) * (H - PAD.top - PAD.bottom);

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.day).toFixed(1)},${y(p.weight).toFixed(1)}`).join(' ');
  const area = `${path} L${x(maxDay).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * maxDay));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Concentrated holding weight over time">
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="chart-grid" />
          <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="chart-label">
            {Number((t * 100).toFixed(1))}%
          </text>
        </g>
      ))}
      {xTicks.map((d) => (
        <text key={d} x={x(d)} y={H - 8} textAnchor="middle" className="chart-label">
          {d === 0 ? 'today' : `${d}d`}
        </text>
      ))}
      <path d={area} className="chart-area" />
      <path d={path} className="chart-line" fill="none" />
      <line
        x1={PAD.left}
        x2={W - PAD.right}
        y1={y(targetWeight)}
        y2={y(targetWeight)}
        className="chart-target"
      />
      <text x={W - PAD.right} y={y(targetWeight) - 6} textAnchor="end" className="chart-target-label">
        target {(targetWeight * 100).toFixed(0)}%
      </text>
      <circle cx={x(0)} cy={y(series[0].weight)} r={4} className="chart-dot" />
      <circle cx={x(maxDay)} cy={y(series[series.length - 1].weight)} r={4} className="chart-dot" />
    </svg>
  );
}
