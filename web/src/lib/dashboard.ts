export interface Progress {
  done: number;
  total: number;
  percent: number;
}

/** Today's completion across finished, due and new cards. Zero-safe. */
export function progressOf({
  due,
  fresh,
  done,
}: {
  due: number;
  fresh: number;
  done: number;
}): Progress {
  const total = due + fresh + done;
  const percent =
    total === 0 ? 0 : Math.min(100, Math.max(0, Math.round((done / total) * 100)));
  return { done, total, percent };
}

export interface WeekDay {
  date: string;
  label: string;
  active: boolean;
}

const DAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

/** Seven local-day keys ending at `today`, oldest first. */
export function weekDays(
  today: Date,
  reviewsByDate: Record<string, number>,
): WeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today);
    day.setUTCDate(day.getUTCDate() - (6 - index));
    const date = day.toISOString().slice(0, 10);
    return {
      date,
      label: DAY_LABELS[day.getUTCDay()],
      active: (reviewsByDate[date] ?? 0) > 0,
    };
  });
}
