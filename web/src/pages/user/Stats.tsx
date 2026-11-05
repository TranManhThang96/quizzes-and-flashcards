import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function Stats() {
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  const data = stats.data;
  const rows: [string, string][] = [
    ["Chuỗi ngày liên tiếp", `${data.streak_days} ngày`],
    ["Đã ôn hôm nay", `${data.reviews_today} lượt`],
    ["Đến hạn hôm nay", `${data.due_today} thẻ`],
    ["Thẻ mới còn lại", `${data.new_remaining} thẻ`],
    ["Tỷ lệ đúng 7 ngày", `${Math.round(data.accuracy_7d * 100)}%`],
  ];
  return (
    <div className="grid gap-4">
      <PageTitle>Thống kê</PageTitle>
      <Card>
        <dl className="grid gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 border-b border-line pb-2 last:border-0">
              <dt className="text-muted">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
