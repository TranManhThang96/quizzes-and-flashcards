import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Heatmap } from "../../components/app/Heatmap";
import { TopicMastery } from "../../components/app/TopicMastery";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";
import { BarChart } from "../../components/ui/charts";
import { accuracyLine, heatmapWeeks } from "../../lib/stats";

export default function Stats() {
  const [days, setDays] = useState<7 | 30>(30);
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  const series = useQuery({
    queryKey: qk.series(days),
    queryFn: () => userApi.statsSeries(days),
  });

  if (stats.isPending || series.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  if (series.isError) return <ErrorNote error={series.error} />;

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
      <PageTitle>Thống kê</PageTitle>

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
