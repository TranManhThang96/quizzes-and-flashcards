import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { ProgressRing } from "../../components/app/ProgressRing";
import { InstallBanner } from "../../components/app/InstallBanner";
import { StreakStrip } from "../../components/app/StreakStrip";
import { TopicProgress, type TopicRow } from "../../components/app/TopicProgress";
import { Card, ErrorNote, LinkButton, Spinner } from "../../components/ui";
import { Icon } from "../../components/ui/icon";
import { progressOf, weekDays } from "../../lib/dashboard";
import { groupByTopic } from "../../lib/queue";

export default function Today() {
  const client = useQueryClient();
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  const queue = useQuery({
    queryKey: qk.queue({ limit: 100, view: "today" }),
    queryFn: () => userApi.queue({ limit: 100 }),
  });
  const wrong = useQuery({
    queryKey: qk.wrong,
    queryFn: () => userApi.wrong(30),
    staleTime: 60_000,
  });
  const series = useQuery({
    queryKey: qk.series(7),
    queryFn: () => userApi.statsSeries(7),
  });
  const attempts = useQuery({
    queryKey: qk.attempts,
    queryFn: () => userApi.attempts({ limit: 1 }),
  });

  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} />;

  const data = stats.data;
  const remaining = data.due_today + data.new_remaining;
  const progress = progressOf({
    due: data.due_today,
    fresh: data.new_remaining,
    done: data.reviews_today,
  });

  const groups = queue.data ? groupByTopic(queue.data) : [];
  const rows: TopicRow[] = (series.data?.topics ?? [])
    .filter((topic) => topic.published > 0 || topic.seen > 0)
    .map((topic) => ({
      ...topic,
      fresh: groups.find((group) => group.topic_id === topic.topic_id)?.fresh ?? 0,
    }));

  const reviewed = Object.fromEntries(
    (series.data?.days ?? []).map((day) => [day.date, day.reviews]),
  );
  const lastDay = series.data?.days.at(-1)?.date;
  const week = series.data
    ? weekDays(new Date(`${lastDay}T00:00:00Z`), reviewed)
    : [];
  const latest = attempts.data?.[0];

  const refresh = () => {
    void client.invalidateQueries({ queryKey: qk.stats });
    void client.invalidateQueries({ queryKey: ["queue"] });
    void client.invalidateQueries({ queryKey: qk.wrong });
    void client.invalidateQueries({ queryKey: qk.attempts });
    void client.invalidateQueries({ queryKey: ["stats", "series"] });
  };

  return (
    <div className="grid gap-4">
      <InstallBanner />
      <Card className="grid gap-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-muted">Tiến độ hôm nay</p>
          <button
            type="button"
            onClick={refresh}
            aria-label="Làm mới"
            className="grid h-11 w-11 place-content-center rounded-full text-muted hover:text-fg"
          >
            <Icon name="refresh" size={18} />
          </button>
        </div>
        <div className="flex items-center gap-4">
          <ProgressRing value={progress.percent} label="Tiến độ hôm nay">
            <span className="font-display text-2xl font-semibold">
              {progress.percent}%
            </span>
            <span className="text-xs text-muted">
              {progress.done}/{progress.total}
            </span>
          </ProgressRing>
          <div className="grid min-w-0 flex-1 gap-3">
            <p className="font-display text-xl font-semibold">
              {remaining > 0 ? `Còn ${remaining} thẻ` : "Đã xong hôm nay"}
            </p>
            <LinkButton to="/study">
              {remaining > 0 ? "Bắt đầu ôn" : "Ôn thêm"}
            </LinkButton>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-3 gap-2">
        <Card className="grid gap-1 p-3 text-center">
          <span className="text-xs text-muted">Đến hạn</span>
          <span
            className="font-display text-2xl font-semibold"
            data-testid="due-today"
          >
            {data.due_today}
          </span>
        </Card>
        <Card className="grid gap-1 p-3 text-center">
          <span className="text-xs text-muted">Mới</span>
          <span className="font-display text-2xl font-semibold">
            {data.new_remaining}
          </span>
        </Card>
        <Card className="grid gap-1 p-3 text-center">
          <span className="text-xs text-muted">Chuỗi</span>
          <span
            className="font-display text-2xl font-semibold"
            data-testid="streak"
          >
            {data.streak_days}
          </span>
        </Card>
      </div>

      {week.length > 0 ? (
        <Card className="grid gap-3">
          <h2 className="text-sm font-medium text-muted">7 ngày qua</h2>
          <StreakStrip days={week} />
        </Card>
      ) : null}

      <Card className="grid gap-2">
        <h2 className="font-semibold">Chủ đề</h2>
        <TopicProgress rows={rows} />
      </Card>

      {wrong.data && wrong.data.length > 0 ? (
        <Link to="/review-wrong" className="block">
          <Card className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <Icon name="target" size={18} className="text-danger" />
              <span>
                <span className="block font-medium">Câu sai</span>
                <span className="text-sm text-muted">
                  {wrong.data.length} câu đang chờ ôn lại
                </span>
              </span>
            </span>
            <Icon name="chevron" size={18} className="text-muted" />
          </Card>
        </Link>
      ) : null}

      <Card className="grid gap-2">
        <h2 className="font-semibold">Đề gần nhất</h2>
        {latest ? (
          <Link
            to={`/exams/${latest.exam_id}?attempt=${latest.id}`}
            className="flex items-center justify-between gap-3 rounded-xl p-1 hover:bg-surface-2"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{latest.exam_title}</span>
              <span className="text-xs text-muted">
                {latest.submitted_at
                  ? new Date(latest.submitted_at).toLocaleDateString("vi-VN")
                  : "Chưa nộp"}
              </span>
            </span>
            <span className="shrink-0 font-display text-xl font-semibold">
              {latest.score ?? "—"}
            </span>
          </Link>
        ) : (
          <p className="text-sm text-muted">Bạn chưa làm đề nào.</p>
        )}
      </Card>
    </div>
  );
}
