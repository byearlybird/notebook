export interface LineChartProps {
  /** One point per step along the x axis, oldest first; `null` leaves a gap in the line */
  values: readonly (number | null)[];
  min: number;
  max: number;
  /** Where the y axis draws a rule and a number */
  ticks: readonly number[];
  /** A band to shade, such as a target range */
  band?: readonly [number, number];
  /** Labels under the first and last points, such as their dates */
  startLabel: string;
  endLabel: string;
  /** What the chart shows, since its marks can't be read aloud */
  "aria-label": string;
}

// The drawing's own units; the SVG scales to its container's width.
const WIDTH = 340;
const HEIGHT = 150;
const PAD = { left: 22, right: 8, top: 8, bottom: 20 };
// Past this many points, dots on each crowd into the line itself
const MAX_DOTTED_POINTS = 31;

/**
 * A line over evenly spaced steps, such as a daily average, with an optional
 * band behind it. A missing value breaks the line rather than bridging it, and
 * the latest point is marked in the accent. It draws only what a small trend
 * needs: no hover, legend or second series. Reach for a charting library when
 * one of those is wanted.
 */
export function LineChart({
  values,
  min,
  max,
  ticks,
  band,
  startLabel,
  endLabel,
  "aria-label": ariaLabel,
}: LineChartProps) {
  const x = (index: number) =>
    PAD.left +
    (WIDTH - PAD.left - PAD.right) * (values.length <= 1 ? 0.5 : index / (values.length - 1));
  const y = (value: number) =>
    PAD.top + (HEIGHT - PAD.top - PAD.bottom) * (1 - (value - min) / (max - min));

  const points = values.flatMap((value, index) =>
    value === null
      ? []
      : [
          {
            index,
            x: x(index),
            y: y(value),
            // A lone moveto strokes nothing, so a point between two gaps exists only as its dot
            alone: (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null,
          },
        ],
  );
  let path = "";
  for (const [i, point] of points.entries()) {
    const joined = i > 0 && points[i - 1]?.index === point.index - 1;
    path += `${joined ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }
  const latest = points.at(-1);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={ariaLabel}
      // Text is in the drawing's units, so it scales with the chart
      className="block h-auto w-full overflow-visible text-[10px]"
    >
      {band && (
        <rect
          x={PAD.left}
          y={y(band[1])}
          width={WIDTH - PAD.left - PAD.right}
          height={y(band[0]) - y(band[1])}
          className="fill-accent-border"
        />
      )}
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={PAD.left}
            x2={WIDTH - PAD.right}
            y1={y(tick)}
            y2={y(tick)}
            className="stroke-border"
          />
          <text x={PAD.left - 6} y={y(tick) + 3} textAnchor="end" className="fill-text-muted">
            {tick}
          </text>
        </g>
      ))}
      <path
        d={path}
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-text"
      />
      {points
        .filter((point) => point.alone || values.length <= MAX_DOTTED_POINTS)
        .map((point) => (
          <circle key={point.index} cx={point.x} cy={point.y} r={2} className="fill-text" />
        ))}
      {latest && (
        <circle
          cx={latest.x}
          cy={latest.y}
          r={4}
          strokeWidth={2}
          className="fill-accent-fill stroke-bg"
        />
      )}
      <text x={PAD.left} y={HEIGHT - 4} className="fill-text-muted">
        {startLabel}
      </text>
      <text x={WIDTH - PAD.right} y={HEIGHT - 4} textAnchor="end" className="fill-text-muted">
        {endLabel}
      </text>
    </svg>
  );
}
