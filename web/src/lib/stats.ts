import type { SeriesDay } from "../api/types";

/** `span` days ending at `today`, with missing dates filled as zero. */
export function fillDays(
  points: readonly SeriesDay[],
  span: number,
  today: Date,
): SeriesDay[] {
  const byDate = new Map(points.map((point) => [point.date, point]));
  return Array.from({ length: span }, (_, index) => {
    const day = new Date(today);
    day.setUTCDate(day.getUTCDate() - (span - 1 - index));
    const date = day.toISOString().slice(0, 10);
    return byDate.get(date) ?? { date, reviews: 0, correct: 0 };
  });
}

/** Columns of seven days, oldest first. */
export function heatmapWeeks(points: readonly SeriesDay[]): SeriesDay[][] {
  const weeks: SeriesDay[][] = [];
  for (let index = 0; index < points.length; index += 7) {
    weeks.push(points.slice(index, index + 7));
  }
  return weeks;
}

/** Correct percentage per day; zero-review days stay at zero. */
export function accuracyLine(points: readonly SeriesDay[]): number[] {
  return points.map((point) =>
    point.reviews === 0 ? 0 : Math.round((point.correct / point.reviews) * 100),
  );
}
