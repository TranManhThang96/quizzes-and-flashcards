import type { TopicStat } from "../../api/types";
import { ProgressBar } from "../ui/progress";

export function TopicMastery({ topics }: { topics: TopicStat[] }) {
  if (topics.length === 0) {
    return <p className="text-sm text-muted">Chưa có chủ đề nào.</p>;
  }
  return (
    <ul className="grid gap-3">
      {topics.map((topic) => {
        const percent = topic.published === 0 ? 0 : (topic.seen / topic.published) * 100;
        return (
          <li key={topic.topic_id} className="grid gap-1">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium">{topic.name}</span>
              <span className="shrink-0 text-muted">
                {topic.seen}/{topic.published} · {Math.round(topic.accuracy * 100)}%
              </span>
            </div>
            <ProgressBar
              value={percent}
              label={`${topic.name}: đã học ${topic.seen}/${topic.published}`}
            />
          </li>
        );
      })}
    </ul>
  );
}
