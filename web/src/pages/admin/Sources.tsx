import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { Source } from "../../api/types";
import { Button, Card, ErrorNote, Field, PageTitle, inputClass } from "../../components/ui";
import { LEVELS, type Level } from "../../lib/levels";
import { jobRefetchInterval, jobStatusText, jobsRefetchInterval } from "../../lib/jobs";
import { parseWhole } from "../../lib/numbers";

/** What the job form needs from a source. `preview` only exists right after creation. */
interface PickedSource {
  id: number;
  chars: number;
  preview?: string;
}

type Mode = "text" | "url" | "pdf";

function SourceForm({ onCreated }: { onCreated: (source: Source) => void }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const create = useMutation({
    mutationFn: () => {
      if (mode === "text") return adminApi.sourceFromText(text);
      if (mode === "url") return adminApi.sourceFromUrl(url);
      if (!file) throw new Error("no file");
      return adminApi.sourceFromPdf(file);
    },
    onSuccess: (source) => {
      void client.invalidateQueries({ queryKey: qk.admin.sources });
      onCreated(source);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  const ready =
    mode === "text" ? text.trim() !== "" : mode === "url" ? url.trim() !== "" : file !== null;

  return (
    <Card>
      <form onSubmit={submit} className="grid gap-3" aria-label="Tạo nguồn">
        <div role="tablist" aria-label="Loại nguồn" className="flex gap-2">
          {(["text", "url", "pdf"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-11 rounded-xl border-2 px-4 ${
                mode === m ? "border-accent bg-accent-soft" : "border-line"
              }`}
            >
              {m === "text" ? "Dán văn bản" : m === "url" ? "URL" : "Tải PDF"}
            </button>
          ))}
        </div>
        {mode === "text" ? (
          <Field label="Văn bản nguồn" hint="Tối đa 200.000 ký tự.">
            <textarea
              className={inputClass}
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
        ) : null}
        {mode === "url" ? (
          <Field label="URL" hint="Chỉ http/https. Server từ chối địa chỉ nội bộ.">
            <input
              className={inputClass}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>
        ) : null}
        {mode === "pdf" ? (
          <Field label="Tệp PDF" hint="Tối đa 20 MB, cần có lớp văn bản (không OCR).">
            <input
              className={inputClass}
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </Field>
        ) : null}
        <Button type="submit" disabled={!ready || create.isPending}>
          {create.isPending ? "Đang trích xuất…" : "Tạo nguồn"}
        </Button>
        <ErrorNote error={create.error} />
      </form>
    </Card>
  );
}

function JobForm({ source, onCreated }: { source: PickedSource; onCreated: (jobId: number) => void }) {
  const client = useQueryClient();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [topicId, setTopicId] = useState("");
  const [kind, setKind] = useState<"flashcard" | "vocab" | "question">("question");
  const [counts, setCounts] = useState<Record<Level, string>>({
    easy: "5",
    medium: "5",
    hard: "0",
    expert: "0",
  });

  const parsed = LEVELS.map((level) => ({
    level,
    count: counts[level].trim() === "" ? 0 : parseWhole(counts[level]),
  }));
  const invalidCount = parsed.some((row) => row.count === null);
  const levels = parsed.flatMap((row) =>
    row.count !== null && row.count > 0 ? [{ level: row.level, count: row.count }] : [],
  );
  const total = levels.reduce((sum, row) => sum + row.count, 0);

  const create = useMutation({
    mutationFn: () =>
      adminApi.createJob({
        source_id: source.id,
        topic_id: Number(topicId),
        params: { kind, levels },
      }),
    onSuccess: (job) => {
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      onCreated(job.id);
    },
  });

  return (
    <Card className="grid gap-3">
      <p className="font-semibold">
        Sinh nội dung từ nguồn #{source.id} ({source.chars} ký tự)
      </p>
      {source.preview ? (
        <p className="rounded-xl bg-accent-soft p-3 text-sm">{source.preview}</p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Chủ đề">
          <select
            className={inputClass}
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
          >
            <option value="">Chọn chủ đề</option>
            {topics.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Loại nội dung">
          <select
            className={inputClass}
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="question">question</option>
            <option value="flashcard">flashcard</option>
            <option value="vocab">vocab</option>
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {LEVELS.map((level) => (
          <Field key={level} label={`Số ${level}`}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={counts[level]}
              onChange={(e) => setCounts({ ...counts, [level]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <p className="text-sm text-muted">
        Tổng {total} item (tối đa 50 mỗi job). Kết quả vào hàng đợi nháp.
      </p>
      {invalidCount ? (
        <p className="text-sm text-danger">Số lượng phải là số nguyên không âm.</p>
      ) : null}
      <Button
        disabled={!topicId || invalidCount || total === 0 || total > 50 || create.isPending}
        onClick={() => create.mutate()}
      >
        Tạo job
      </Button>
      <ErrorNote error={create.error} />
    </Card>
  );
}

/** Follows the job just created with GET /api/admin/jobs/{id}, every 2 s until it settles. */
function JobWatcher({ id }: { id: number }) {
  const client = useQueryClient();
  const job = useQuery({
    queryKey: ["admin", "job", id],
    queryFn: () => adminApi.job(id),
    refetchInterval: (query) => jobRefetchInterval(query.state.data),
    staleTime: 0,
  });
  const status = job.data?.status;
  // A finished job means new drafts and a changed job list.
  useEffect(() => {
    if (status === "succeeded" || status === "failed") {
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
    }
  }, [status, client]);
  return (
    <Card className="grid gap-1" aria-live="polite">
      <p className="font-semibold">Job #{id}</p>
      <ErrorNote error={job.error} />
      <p role="status" data-testid="job-status">
        {job.data ? jobStatusText(job.data) : "Đang tải…"}
      </p>
    </Card>
  );
}

function Jobs() {
  const jobs = useQuery({
    queryKey: qk.admin.jobs,
    queryFn: () => adminApi.jobs({ limit: 20 }),
    refetchInterval: (query) => jobsRefetchInterval(query.state.data),
    staleTime: 0,
  });
  return (
    <Card className="grid gap-2">
      <p className="font-semibold">Job gần đây</p>
      <ErrorNote error={jobs.error} />
      {jobs.data?.length === 0 ? <p className="text-muted">Chưa có job.</p> : null}
      <ul className="grid gap-2">
        {jobs.data?.map((job) => (
          <li
            key={job.id}
            className="flex flex-wrap justify-between gap-2 border-b border-line pb-2 text-sm last:border-0"
          >
            <span>
              #{job.id} · nguồn #{job.source_id} · chủ đề #{job.topic_id}
            </span>
            <span role="status">{jobStatusText(job)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Sources() {
  const sources = useQuery({ queryKey: qk.admin.sources, queryFn: adminApi.sources });
  const [selected, setSelected] = useState<PickedSource | null>(null);
  const [watching, setWatching] = useState<number | null>(null);
  return (
    <div className="grid max-w-4xl gap-4">
      <PageTitle>Nguồn và sinh nội dung</PageTitle>
      <SourceForm onCreated={setSelected} />
      {selected ? <JobForm key={selected.id} source={selected} onCreated={setWatching} /> : null}
      {watching !== null ? <JobWatcher key={watching} id={watching} /> : null}
      <Jobs />
      <Card className="grid gap-2">
        <p className="font-semibold">Nguồn đã tạo</p>
        <ErrorNote error={sources.error} />
        <ul className="grid gap-2">
          {sources.data?.map((source) => (
            <li key={source.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">
                #{source.id} · {source.kind} · {source.chars} ký tự{" "}
                {source.url ? `· ${source.url}` : ""}
              </span>
              <Button variant="secondary" className="min-h-9" onClick={() => setSelected(source)}>
                Sinh từ nguồn này
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
