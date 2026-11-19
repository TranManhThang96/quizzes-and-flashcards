import type { SeriesDay } from "../../api/types";

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;
const TONES = [
  "bg-surface-2",
  "bg-accent-soft",
  "bg-accent/50",
  "bg-accent",
] as const;

function level(reviews: number): number {
  if (reviews === 0) return 0;
  if (reviews < 3) return 1;
  if (reviews < 6) return 2;
  return 3;
}

/** Activity heatmap: one column per week, seven rows per weekday. */
export function Heatmap({ weeks }: { weeks: SeriesDay[][] }) {
  const first = weeks[0]?.[0];
  const startDay = first ? new Date(`${first.date}T00:00:00Z`).getUTCDay() : 1;
  const labels = Array.from(
    { length: 7 },
    (_, index) => WEEKDAYS[(startDay + index) % 7],
  );

  return (
    <div className="grid gap-2">
      <div className="flex gap-1.5">
        <div className="grid grid-rows-7 gap-1">
          {labels.map((label, index) => (
            <span
              key={index}
              className="grid h-3 items-center text-[10px] leading-none text-muted"
            >
              {label}
            </span>
          ))}
        </div>
        <div className="grid grid-flow-col grid-rows-7 gap-1">
          {weeks.map((week) =>
            week.map((day) => (
              <span
                key={day.date}
                title={`${day.date}: ${day.reviews} lượt`}
                aria-label={`${day.date}: ${day.reviews} lượt ôn`}
                className={`h-3 w-3 rounded-[3px] ${TONES[level(day.reviews)]}`}
              />
            )),
          )}
        </div>
      </div>
      <div className="flex items-center justify-end gap-1 text-[10px] text-muted">
        Ít
        {TONES.map((tone) => (
          <span key={tone} className={`h-3 w-3 rounded-[3px] ${tone}`} />
        ))}
        Nhiều
      </div>
    </div>
  );
}
