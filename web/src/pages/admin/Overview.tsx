import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { adminApi } from "../../api/endpoints";
import type { AdminOverview, Job } from "../../api/types";
import { Badge, type BadgeTone } from "../../components/ui/badge";
import { BarChart } from "../../components/ui/charts";
import { Icon, type IconName } from "../../components/ui/icon";
import { ErrorNote } from "../../components/ui";
import { PageHeader } from "../../components/admin/PageHeader";
import { Skeleton } from "../../components/admin/Skeleton";

function StatCard({
  label,
  value,
  icon,
  href,
  loading,
}: {
  label: string;
  value: number;
  icon: IconName;
  href: string;
  loading: boolean;
}) {
  return (
    <Link
      to={href}
      className="rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong"
    >
      <div className="flex items-center justify-between text-muted">
        <span className="text-[12px] font-medium">{label}</span>
        <Icon name={icon} size={16} />
      </div>
      <p className="mt-2 text-3xl font-semibold tabular-nums">
        {loading ? <Skeleton width="3rem" className="h-8" /> : value}
      </p>
      <span className="mt-1 inline-flex items-center gap-1 text-[12px] text-accent">
        Mở <Icon name="chevron" size={12} />
      </span>
    </Link>
  );
}

const JOB_TONES: Record<string, BadgeTone> = {
  queued: "muted",
  running: "accent",
  succeeded: "ok",
  failed: "danger",
};

function JobRow({ job }: { job: Job }) {
  return (
    <li className="flex items-center gap-2 border-b border-line py-2 last:border-0">
      <span className="font-mono text-[12px] text-muted">#{job.id}</span>
      <span className="min-w-0 flex-1 truncate text-[13px]">
        Chủ đề #{job.topic_id} · nguồn #{job.source_id}
      </span>
      <span className="text-[11px] text-muted">{job.candidate_count} câu</span>
      <Badge tone={JOB_TONES[job.status] ?? "muted"}>{job.status}</Badge>
    </li>
  );
}

function ChartCard({ data, loading }: { data: AdminOverview["reviews_7d"]; loading: boolean }) {
  const total = data.reduce((sum, day) => sum + day.reviews, 0);
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Hoạt động ôn tập</h2>
        <span className="text-[12px] text-muted">{total} lượt / 7 ngày</span>
      </div>
      {loading ? (
        <Skeleton className="h-36" />
      ) : (
        <>
          <BarChart data={data} height={140} />
          <div className="mt-1 flex justify-between text-[10px] text-muted">
            {data.map((day) => (
              <span key={day.date}>{day.date.slice(5)}</span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export default function Overview() {
  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: adminApi.overview });
  const data = overview.data;
  const loading = overview.isPending;

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Tổng quan"
        description="Trạng thái nội dung và hoạt động 7 ngày"
        action={
          <>
            <Link
              to="/admin/sources"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-medium text-on-accent"
            >
              <Icon name="plus" size={14} /> Tạo nguồn
            </Link>
            <Link
              to="/admin/drafts"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium"
            >
              <Icon name="check" size={14} /> Duyệt nháp
            </Link>
          </>
        }
      />
      <ErrorNote error={overview.error} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Nháp chờ duyệt" value={data?.drafts ?? 0} icon="check" href="/admin/drafts" loading={loading} />
        <StatCard label="Job đang chạy" value={data?.jobs_active ?? 0} icon="layers" href="/admin/sources" loading={loading} />
        <StatCard
          label="Câu hỏi đã xuất bản"
          value={data?.published_questions ?? 0}
          icon="file"
          href="/admin/questions?status=published"
          loading={loading}
        />
        <StatCard
          label="Khái niệm có câu"
          value={data?.published_concepts ?? 0}
          icon="book"
          href="/admin/concepts"
          loading={loading}
        />
        <StatCard label="Tài khoản hoạt động" value={data?.users_active ?? 0} icon="users" href="/admin/users" loading={loading} />
      </div>
      <div className="grid gap-3 xl:grid-cols-[2fr_1fr]">
        <ChartCard data={data?.reviews_7d ?? []} loading={loading} />
        <section className="rounded-lg border border-line bg-surface p-4">
          <h2 className="mb-2 text-sm font-semibold">Job gần đây</h2>
          {loading ? (
            <div className="grid gap-2">
              <Skeleton />
              <Skeleton width="80%" />
              <Skeleton width="60%" />
            </div>
          ) : data && data.recent_jobs.length > 0 ? (
            <ul>
              {data.recent_jobs.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-[13px] text-muted">Chưa có job nào.</p>
          )}
        </section>
      </div>
    </div>
  );
}
