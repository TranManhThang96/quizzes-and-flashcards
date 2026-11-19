import type { WeekDay } from "../../lib/dashboard";

/** Seven circles, one per day, filled when that day has reviews. */
export function StreakStrip({ days }: { days: WeekDay[] }) {
  const last = days.length - 1;
  return (
    <ol className="flex items-start justify-between gap-1">
      {days.map((day, index) => (
        <li key={day.date} className="grid flex-1 justify-items-center gap-1">
          <span
            className={`grid h-8 w-8 place-content-center rounded-full text-xs font-semibold ${
              day.active
                ? "bg-accent text-on-accent"
                : "border border-line bg-surface-2"
            } ${index === last ? "ring-2 ring-line-strong ring-offset-2 ring-offset-surface" : ""}`}
            aria-label={`${day.label} ${day.active ? "có ôn" : "chưa ôn"}`}
          >
            {day.active ? "✓" : ""}
          </span>
          <span className="text-[10px] text-muted">{day.label}</span>
        </li>
      ))}
    </ol>
  );
}
