import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { adminApi, qk } from "../../api/endpoints";
import { Card, ErrorNote, PageTitle } from "../../components/ui";

export default function Overview() {
  const drafts = useQuery({
    queryKey: qk.admin.items({ status: "draft", limit: 200 }),
    queryFn: () => adminApi.items({ status: "draft", limit: 200 }),
  });
  const jobs = useQuery({ queryKey: qk.admin.jobs, queryFn: () => adminApi.jobs({ limit: 20 }) });
  const active = jobs.data?.filter((j) => j.status === "queued" || j.status === "running").length;
  return (
    <div className="grid gap-4">
      <PageTitle>Tổng quan quản trị</PageTitle>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">Nháp chờ duyệt</p>
          <p className="text-4xl font-semibold">
            {drafts.isPending ? "…" : drafts.data ? drafts.data.length : "—"}
          </p>
          <ErrorNote error={drafts.error} />
          <Link to="/admin/drafts" className="text-accent underline">
            Mở hàng đợi duyệt
          </Link>
        </Card>
        <Card>
          <p className="text-sm text-muted">Job sinh nội dung đang chạy</p>
          <p className="text-4xl font-semibold">{jobs.isPending ? "…" : (active ?? "—")}</p>
          <ErrorNote error={jobs.error} />
          <Link to="/admin/sources" className="text-accent underline">
            Nguồn và job
          </Link>
        </Card>
      </div>
    </div>
  );
}
