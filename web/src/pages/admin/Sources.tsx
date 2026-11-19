import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { Job, Source, SourceListItem } from "../../api/types";
import { jobsRefetchInterval, jobStatusText, progressOf } from "../../lib/jobs";
import { Badge, type BadgeTone } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { ProgressBar } from "../../components/ui/progress";
import { ErrorNote } from "../../components/ui";
import { DataTable, type Column } from "../../components/admin/DataTable";
import { EmptyState } from "../../components/admin/EmptyState";
import { JobForm } from "../../components/admin/JobForm";
import { PageHeader } from "../../components/admin/PageHeader";
import { ReviewModal } from "../../components/admin/ReviewModal";
import { SourceDrawer } from "../../components/admin/SourceDrawer";
import { Toolbar } from "../../components/admin/Toolbar";

type Picked = Pick<SourceListItem, "id" | "kind" | "chars" | "created_at"> & { preview?: string };

const JOB_TONES: Record<string, BadgeTone> = {
  queued: "muted",
  running: "accent",
  succeeded: "ok",
  failed: "danger",
};

function dateOf(value: string): string {
  return new Date(value).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}

function JobProgress({ job }: { job: Job }) {
  const progress = progressOf(job);
  return (
    <div className="grid w-40 gap-1">
      <ProgressBar value={progress.percent} label={`Tiến độ job ${job.id}`} />
      <span className="text-[11px] text-muted">
        {progress.done}/{progress.total || "?"} câu
      </span>
    </div>
  );
}

export default function Sources() {
  const sources = useQuery({ queryKey: qk.admin.sources, queryFn: adminApi.sources });
  const jobs = useQuery({
    queryKey: qk.admin.jobs,
    queryFn: () => adminApi.jobs({ limit: 50 }),
    refetchInterval: (query) => jobsRefetchInterval(query.state.data),
    staleTime: 0,
  });
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [search, setSearch] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selected, setSelected] = useState<Picked | null>(null);
  const [reviewJob, setReviewJob] = useState<Job | null>(null);
  const autoOpened = useRef<Set<number>>(new Set());

  useEffect(() => {
    const handler = () => setDrawerOpen(true);
    window.addEventListener("admin:new-source", handler);
    return () => window.removeEventListener("admin:new-source", handler);
  }, []);

  useEffect(() => {
    const next = jobs.data?.find(
      (job) =>
        job.status === "succeeded" &&
        job.reviewed_at === null &&
        job.candidate_count > 0 &&
        !autoOpened.current.has(job.id),
    );
    if (next) {
      autoOpened.current.add(next.id);
      setReviewJob(next);
    }
  }, [jobs.data]);

  const needle = search.trim().toLowerCase();
  const sourceRows = (sources.data ?? []).filter(
    (source) => !needle || `${source.id} ${source.kind} ${source.url ?? ""}`.toLowerCase().includes(needle),
  );
  const topicNames = new Map(topics.data?.map((topic) => [topic.id, topic.name]));

  const sourceColumns: Column<SourceListItem>[] = [
    {
      key: "id",
      header: "ID",
      width: "60px",
      render: (source) => <span className="font-mono text-[12px] text-muted">#{source.id}</span>,
    },
    {
      key: "kind",
      header: "Loại",
      width: "80px",
      render: (source) => <Badge tone="muted">{source.kind}</Badge>,
    },
    {
      key: "chars",
      header: "Ký tự",
      width: "90px",
      align: "right",
      sortValue: (source) => source.chars,
      render: (source) => <span className="tabular-nums">{source.chars.toLocaleString("vi-VN")}</span>,
    },
    {
      key: "created",
      header: "Ngày",
      width: "120px",
      sortValue: (source) => source.created_at,
      render: (source) => <span className="text-[12px] text-muted">{dateOf(source.created_at)}</span>,
    },
    {
      key: "action",
      header: "",
      width: "90px",
      render: (source) => (
        <div onClick={(event) => event.stopPropagation()}>
          <Button size="sm" variant="secondary" onClick={() => setSelected(source)}>
            Sinh
          </Button>
        </div>
      ),
    },
  ];

  const jobColumns: Column<Job>[] = [
    {
      key: "id",
      header: "ID",
      width: "60px",
      sortValue: (job) => job.id,
      render: (job) => <span className="font-mono text-[12px] text-muted">#{job.id}</span>,
    },
    {
      key: "source",
      header: "Nguồn",
      width: "90px",
      render: (job) => <span className="text-[12px]">#{job.source_id}</span>,
    },
    {
      key: "topic",
      header: "Chủ đề",
      width: "140px",
      render: (job) => <span className="text-[12px]">{topicNames.get(job.topic_id) ?? `#${job.topic_id}`}</span>,
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "190px",
      render: (job) => (
        <div className="grid gap-1">
          <Badge tone={JOB_TONES[job.status] ?? "muted"}>{job.status}</Badge>
          <span data-testid="job-status" className="text-[11px] text-muted">
            {jobStatusText(job)}
          </span>
        </div>
      ),
    },
    {
      key: "progress",
      header: "Tiến độ",
      width: "180px",
      render: (job) => <JobProgress job={job} />,
    },
    {
      key: "created",
      header: "Tạo lúc",
      width: "120px",
      sortValue: (job) => job.created_at,
      render: (job) => <span className="text-[12px] text-muted">{dateOf(job.created_at)}</span>,
    },
    {
      key: "action",
      header: "",
      width: "120px",
      render: (job) => (
        <div onClick={(event) => event.stopPropagation()}>
          {job.status === "succeeded" ? (
            <Button size="sm" onClick={() => setReviewJob(job)}>
              Duyệt {job.candidate_count} câu
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Nguồn & sinh"
        description="Tạo nguồn, sinh bản nháp bằng AI rồi duyệt trước khi lưu vào kho."
        action={
          <Button size="sm"  onClick={() => setDrawerOpen(true)}>
            Tạo nguồn
          </Button>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <section className="grid content-start gap-3">
          <Toolbar search={search} onSearch={setSearch} placeholder="Tìm nguồn…" />
          <ErrorNote error={sources.error} />
          <DataTable
            rows={sourceRows}
            columns={sourceColumns}
            loading={sources.isPending}
            onRowClick={(source) => setSelected(source)}
            empty={<EmptyState title="Chưa có nguồn" body="Tạo nguồn văn bản, URL hoặc PDF." />}
          />
        </section>
        <section className="grid content-start gap-3">
          {selected ? (
            <JobForm
              key={selected.id}
              source={{ id: selected.id, chars: selected.chars, preview: selected.preview }}
              onCreated={() => void jobs.refetch()}
            />
          ) : (
            <EmptyState title="Chọn một nguồn" body="Bấm “Sinh” trên một nguồn để cấu hình job." />
          )}
        </section>
      </div>

      <section className="grid gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Job sinh nội dung</h2>
          <span className="text-[12px] text-muted">Tự làm mới mỗi 2 giây khi có job chạy</span>
        </div>
        <ErrorNote error={jobs.error} />
        <DataTable
          rows={jobs.data ?? []}
          columns={jobColumns}
          loading={jobs.isPending}
          empty={<EmptyState title="Chưa có job" body="Chọn nguồn và tạo job để bắt đầu sinh nội dung." />}
        />
      </section>

      <SourceDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onCreated={(source: Source) =>
          setSelected({ id: source.id, kind: source.kind, chars: source.chars, preview: source.preview, created_at: new Date().toISOString() })
        }
      />
      <ReviewModal job={reviewJob} open={reviewJob !== null} onClose={() => setReviewJob(null)} />
    </div>
  );
}
