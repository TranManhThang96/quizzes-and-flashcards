import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import { LEVELS, type Level } from "../../lib/levels";
import { parseWhole } from "../../lib/numbers";
import { Button } from "../ui/button";
import { Input, Select } from "../ui/field";
import { ErrorNote } from "../ui";
import { useToast } from "../ui/Toast";

export function JobForm({
  source,
  onCreated,
}: {
  source: { id: number; chars: number; preview?: string };
  onCreated: (jobId: number) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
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
  const invalid = parsed.some((row) => row.count === null);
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
      toast.show(`Đã tạo job #${job.id}`);
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      onCreated(job.id);
    },
  });

  return (
    <section className="grid gap-3 rounded-lg border border-line bg-surface p-4">
      <div>
        <h2 className="text-sm font-semibold">Sinh từ nguồn #{source.id}</h2>
        <p className="text-[12px] text-muted">{source.chars.toLocaleString("vi-VN")} ký tự</p>
      </div>
      {source.preview ? (
        <p className="max-h-32 overflow-auto rounded-md bg-surface-2 p-2 text-[12px] text-muted">{source.preview}</p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Chủ đề</span>
          <Select value={topicId} onChange={(event) => setTopicId(event.target.value)}>
            <option value="">Chọn chủ đề</option>
            {topics.data?.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Loại nội dung</span>
          <Select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="question">Trắc nghiệm</option>
            <option value="flashcard">Flashcard</option>
            <option value="vocab">Từ vựng</option>
          </Select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {LEVELS.map((level) => (
          <label key={level} className="grid gap-1 text-[12px]">
            <span className="font-medium">Số {level}</span>
            <Input
              className="h-8 min-h-8 text-[13px]"
              inputMode="numeric"
              value={counts[level]}
              invalid={parsed.find((row) => row.level === level)?.count === null}
              onChange={(event) => setCounts({ ...counts, [level]: event.target.value })}
            />
          </label>
        ))}
      </div>
      <p className="text-[12px] text-muted">
        Tổng {total} item (tối đa 50 mỗi job). Kết quả vào job chờ duyệt, chưa phải item.
      </p>
      {invalid ? <p className="text-[12px] text-danger">Số lượng phải là số nguyên không âm.</p> : null}
      <Button
        size="sm"
        disabled={!topicId || invalid || total === 0 || total > 50}
        loading={create.isPending}
        onClick={() => create.mutate()}
      >
        Tạo job
      </Button>
      <ErrorNote error={create.error} />
    </section>
  );
}
