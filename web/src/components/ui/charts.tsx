export interface BarPoint {
  date: string;
  reviews: number;
}

/** Bar chart of daily reviews, with an optional 0–100 accuracy line. */
export function BarChart({
  data,
  line,
  height = 140,
}: {
  data: BarPoint[];
  line?: number[];
  height?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.reviews));
  const slot = 24;
  const width = Math.max(320, data.length * slot);
  const plot = height - 24;
  const linePoints = line
    ?.map((value, i) => {
      const x = i * slot + slot / 2;
      const y = height - 20 - (Math.min(100, Math.max(0, value)) / 100) * plot;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Lượt ôn theo ngày"
      preserveAspectRatio="none"
      style={{ width: "100%", height }}
    >
      {data.map((d, i) => {
        const h = (d.reviews / max) * plot;
        return (
          <rect
            key={d.date}
            x={i * slot + 4}
            y={height - 20 - h}
            width={16}
            height={h}
            rx={3}
            className="fill-accent"
          >
            <title>{`${d.date}: ${d.reviews} lượt`}</title>
          </rect>
        );
      })}
      {linePoints ? (
        <polyline
          points={linePoints}
          fill="none"
          stroke="var(--warn)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      ) : null}
    </svg>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const points = values
    .map((v, i) => `${i * 10},${20 - (v / max) * 18}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 22" className="h-6 w-24" aria-hidden="true">
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}
