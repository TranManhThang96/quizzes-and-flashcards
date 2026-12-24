import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Heatmap } from "../../components/app/Heatmap";
import { TopicMastery } from "../../components/app/TopicMastery";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";
import { Badge } from "../../components/ui/badge";
import { BarChart } from "../../components/ui/charts";
import {
  assessmentTone,
  blindSpotMeta,
  formatAccuracy,
  formatIndex,
} from "../../lib/insights";
import { accuracyLine, heatmapWeeks } from "../../lib/stats";

export default function Insights() {
  const [days, setDays] = useState<7 | 30>(30);
  const knowledge = useQuery({ queryKey: qk.insights, queryFn: userApi.insights });
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  const series = useQuery({
    queryKey: qk.series(days),
    queryFn: () => userApi.statsSeries(days),
  });

  if (knowledge.isPending || stats.isPending || series.isPending) return <Spinner />;
  if (knowledge.isError) return <ErrorNote error={knowledge.error} />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  if (series.isError) return <ErrorNote error={series.error} />;

  const report = knowledge.data;
  const data = stats.data;
  const points = series.data.days;
  const reviews = points.reduce((sum, point) => sum + point.reviews, 0);
  const correct = points.reduce((sum, point) => sum + point.correct, 0);
  const accuracy = reviews === 0 ? 0 : Math.round((correct / reviews) * 100);
  const weeks = heatmapWeeks(series.data.heatmap);

  const kpis: [string, string][] = [
    ["Lượt ôn", String(reviews)],
    ["Độ chính xác", `${accuracy}%`],
    ["Chuỗi ngày", `${data.streak_days}`],
    ["Đến hạn", `${data.due_today}`],
  ];

  return (
    <div className="grid gap-3">
      <PageTitle>Kiến thức</PageTitle>

      <Card className="grid gap-3">
        <div>
          <h2 className="font-semibold">Theo chủ đề</h2>
          <p className="text-xs text-muted">
            {report.window_days} ngày gần nhất, chỉ tính lượt ôn có độ tự tin.
          </p>
        </div>
        {report.topics.length === 0 ? (
          <p className="text-sm text-muted">Chưa có chủ đề nào có câu hỏi đã xuất bản.</p>
        ) : (
          <ul className="grid gap-3">
            {report.topics.map((topic) => (
              <li
                key={topic.topic_id}
                data-testid={`topic-${topic.topic_id}`}
                className="grid gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{topic.topic_name}</span>
                  <Badge tone={assessmentTone(topic.assessment)}>{topic.assessment}</Badge>
                </div>
                <p className="text-sm text-muted">
                  Chính xác {formatAccuracy(topic.accuracy)} · Tự tin{" "}
                  {formatIndex(topic.confidence_index)} · {topic.attempts} lượt
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="grid gap-3">
        <div>
          <h2 className="font-semibold">Điểm mù</h2>
          <p className="text-xs text-muted">
            Câu bạn rất tự tin nhưng trả lời sai trong {report.window_days} ngày gần nhất.
          </p>
        </div>
        {report.blind_spots.length === 0 ? (
          <p className="text-sm text-muted">Chưa có điểm mù nào. Cứ tiếp tục ôn đều.</p>
        ) : (
          <ul className="grid gap-2">
            {report.blind_spots.map((spot) => (
              <li
                key={spot.concept_id}
                data-testid="blind-spot"
                className="grid gap-0.5 rounded-2xl bg-surface-2 p-3"
              >
                <span className="font-medium">{spot.concept_title}</span>
                <span className="text-sm text-muted">
                  {spot.topic_name} · {blindSpotMeta(spot)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="inline-flex w-fit rounded-full border border-line bg-surface p-0.5 text-sm">
        {([7, 30] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setDays(value)}
            aria-pressed={days === value}
            className={`min-h-9 rounded-full px-4 ${
              days === value
                ? "bg-accent-soft font-semibold text-accent"
                : "text-muted"
            }`}
          >
            {value} ngày
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {kpis.map(([label, value]) => (
          <Card key={label} className="grid gap-1 p-3">
            <span className="text-xs text-muted">{label}</span>
            <span className="font-display text-2xl font-semibold">{value}</span>
          </Card>
        ))}
      </div>

      <Card className="grid gap-2">
        <h2 className="font-semibold">Lượt ôn theo ngày</h2>
        <BarChart
          data={points.map((point) => ({
            date: point.date,
            reviews: point.reviews,
          }))}
          line={accuracyLine(points)}
        />
        <p className="text-xs text-muted">
          Cột: lượt ôn · Đường: độ chính xác (%)
        </p>
      </Card>

      <Card className="grid gap-2">
        <h2 className="font-semibold">12 tuần qua</h2>
        <Heatmap weeks={weeks} />
      </Card>

      <Card className="grid gap-2">
        <h2 className="font-semibold">Tiến độ theo chủ đề</h2>
        <TopicMastery topics={series.data.topics} />
      </Card>
    </div>
  );
}
