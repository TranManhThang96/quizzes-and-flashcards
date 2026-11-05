import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, LinkButton, PageTitle, Spinner } from "../../components/ui";
import { groupByTopic } from "../../lib/queue";

export default function Today() {
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  // Only counted per topic here; the Study screen fetches its own queue.
  const queue = useQuery({
    queryKey: qk.queue({ limit: 100, view: "today" }),
    queryFn: () => userApi.queue({ limit: 100 }),
  });
  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  const data = stats.data;
  const remaining = data.due_today + data.new_remaining;
  const topics = queue.data ? groupByTopic(queue.data) : [];

  return (
    <div className="grid gap-4">
      <PageTitle>Hôm nay</PageTitle>
      <Card className="grid gap-3">
        <p className="text-sm text-muted">Chuỗi ngày học liên tiếp</p>
        <p className="font-display text-5xl font-semibold" data-testid="streak">
          {data.streak_days}
          <span className="ml-2 text-lg font-normal text-muted">ngày</span>
        </p>
      </Card>
      <Card className="grid gap-3">
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-sm text-muted">Đến hạn</dt>
            <dd className="text-3xl font-semibold" data-testid="due-today">
              {data.due_today}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Thẻ mới còn lại</dt>
            <dd className="text-3xl font-semibold">{data.new_remaining}</dd>
          </div>
        </dl>
        {remaining > 0 ? (
          <LinkButton to="/study">Bắt đầu ôn ({remaining})</LinkButton>
        ) : (
          <p className="text-muted">Bạn đã ôn xong hôm nay.</p>
        )}
      </Card>
      {topics.length > 0 ? (
        <Card className="grid gap-2">
          <h2 className="font-semibold">Hàng đợi theo chủ đề</h2>
          <ul className="grid gap-1">
            {topics.map((topic) => (
              <li key={topic.topic_id}>
                <LinkButton
                  to={`/study?topic_id=${topic.topic_id}`}
                  variant="secondary"
                  className="w-full justify-between"
                >
                  <span>{topic.topic_name}</span>
                  <span className="text-muted">
                    {topic.due} đến hạn · {topic.fresh} mới
                  </span>
                </LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
