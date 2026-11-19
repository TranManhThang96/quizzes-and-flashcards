import { Link } from "react-router-dom";
import type { TopicStat } from "../../api/types";
import { ProgressBar } from "../ui/progress";

export interface TopicRow extends TopicStat {
  fresh: number;
}

/** One row per topic: cards left today and how much of the topic is seen. */
export function TopicProgress({ rows }: { rows: TopicRow[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted">Chưa có chủ đề nào có thẻ.</p>;
  }
  return (
    <ul className="grid gap-1">
      {rows.map((row) => {
        const left = row.due + row.fresh;
        const percent = row.published === 0 ? 0 : (row.seen / row.published) * 100;
        return (
          <li key={row.topic_id}>
            <Link
              to={`/study?topic_id=${row.topic_id}`}
              className="grid min-h-11 gap-1.5 rounded-xl px-1 py-2 hover:bg-surface-2"
            >
              <span className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium">{row.name}</span>
                <span className="shrink-0 text-xs text-muted">
                  {left > 0 ? `${left} thẻ` : "xong"}
                </span>
              </span>
              <ProgressBar
                value={percent}
                label={`${row.name}: đã học ${row.seen}/${row.published}`}
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
