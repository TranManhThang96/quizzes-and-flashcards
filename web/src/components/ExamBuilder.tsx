import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../api/endpoints";
import { messageFor, shortagesOf } from "../api/errors";
import type { AdminExamDetail, AdminQuestion, ExamPreview as Preview } from "../api/types";
import {
  duplicateKeys,
  rowsAreValid,
  shortagesFromPreview,
  totalsOf,
  type BuildRow,
} from "../lib/examBuilder";
import { LEVELS, type Level } from "../lib/levels";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input, Select, Switch } from "./ui/field";
import { ErrorNote } from "./ui";
import { useToast } from "./ui/Toast";
import { ExamPreview } from "./admin/ExamPreview";

interface Row {
  key: number;
  topic_id: string;
  level: Level;
  count: string;
}

function toBuildRows(rows: readonly Row[]): BuildRow[] {
  return rows.map((row) => ({
    topic_id: Number(row.topic_id),
    level: row.level,
    count: row.count.trim() === "" ? 0 : Number(row.count),
  }));
}

let nextKey = 1;
const newRow = (): Row => ({ key: nextKey++, topic_id: "", level: "easy", count: "5" });

export function ExamBuilder({ onCreated }: { onCreated: (exam: AdminExamDetail) => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const topicName = (id: number) => topics.data?.find((topic) => topic.id === id)?.name ?? `#${id}`;

  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [preferWeak, setPreferWeak] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<AdminQuestion[]>([]);

  const build = toBuildRows(rows);
  const complete = rows.every((row) => row.topic_id !== "");
  const valid = complete && rowsAreValid(build);
  const totals = totalsOf(build);
  const dups = duplicateKeys(build);
  const request = { build_config: build, prefer_weak: preferWeak };

  const previewMutation = useMutation({
    mutationFn: () => adminApi.previewExam(request),
    onSuccess: (data) => {
      setPreview(data);
      setPicked(data.items);
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const exam = await adminApi.createExam({ title, ...request });
      const ids = picked.map((item) => item.id);
      const same = exam.items.length === ids.length && exam.items.every((item, index) => item.id === ids[index]);
      return same ? exam : adminApi.patchExam(exam.id, { question_ids: ids });
    },
    onSuccess: (exam) => {
      toast.show(`Đã tạo đề nháp “${exam.title}”`);
      void client.invalidateQueries({ queryKey: qk.admin.exams });
      setTitle("");
      setRows([newRow()]);
      setPreview(null);
      setPicked([]);
      onCreated(exam);
    },
  });

  const replace = useMutation({
    mutationFn: async (item: AdminQuestion) => {
      const pool = (
        await Promise.all(
          (["mcq", "true_false"] as const).map((format) =>
            adminApi.questions({
              status: "published",
              format,
              topic_id: item.topic_id,
              level: item.level as Level,
              limit: 200,
            }),
          ),
        )
      ).flat();
      const used = new Set(picked.map((entry) => entry.id));
      const candidates = pool.filter((entry) => !used.has(entry.id));
      if (candidates.length === 0) throw new Error("none");
      return { old: item.id, choice: candidates[Math.floor(Math.random() * candidates.length)]! };
    },
    onSuccess: ({ old, choice }) =>
      setPicked((current) => current.map((entry) => (entry.id === old ? choice : entry))),
  });

  const patchRow = (key: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setPreview(null);
    setPicked([]);
  };

  const shortages = preview ? shortagesFromPreview(preview.lines) : [];
  const createShortages = shortagesOf(create.error);
  const shortageFor = (row: Row) =>
    shortages.find((entry) => entry.topic_id === Number(row.topic_id) && entry.level === row.level);
  const blocked = shortages.length > 0 || createShortages.length > 0;

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
      <section className="grid content-start gap-3 rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-semibold">Cấu hình đề</h2>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Tiêu đề</span>
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Đề kiểm tra giữa kỳ" />
        </label>

        <div className="grid gap-1">
          <div className="grid grid-cols-[1fr_100px_80px_36px] gap-1 text-[11px] font-medium text-muted">
            <span>Chủ đề</span>
            <span>Level</span>
            <span>Số câu</span>
            <span />
          </div>
          {rows.map((row) => {
            const shortage = shortageFor(row);
            return (
              <div key={row.key} className="grid gap-1">
                <div className="grid grid-cols-[1fr_100px_80px_36px] items-center gap-1">
                  <Select
                    aria-label="Chủ đề của dòng"
                    className="h-8 min-h-8 text-[12px]"
                    value={row.topic_id}
                    onChange={(event) => patchRow(row.key, { topic_id: event.target.value })}
                  >
                    <option value="">Chọn chủ đề</option>
                    {topics.data?.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Level của dòng"
                    className="h-8 min-h-8 text-[12px]"
                    value={row.level}
                    onChange={(event) => patchRow(row.key, { level: event.target.value as Level })}
                  >
                    {LEVELS.map((level) => (
                      <option key={level}>{level}</option>
                    ))}
                  </Select>
                  <Input
                    aria-label="Số câu của dòng"
                    className="h-8 min-h-8 text-[12px]"
                    inputMode="numeric"
                    value={row.count}
                    onChange={(event) => patchRow(row.key, { count: event.target.value })}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label="Xoá dòng"
                    disabled={rows.length === 1}
                    onClick={() => {
                      setRows(rows.filter((entry) => entry.key !== row.key));
                      setPreview(null);
                      setPicked([]);
                    }}
                  >
                    ×
                  </Button>
                </div>
                {shortage ? (
                  <p className="text-[11px] text-danger">
                    Thiếu {shortage.missing} câu <Badge tone="danger">{row.level}</Badge>
                  </p>
                ) : null}
              </div>
            );
          })}
          <div>
            <Button size="sm" variant="secondary" disabled={rows.length >= 50} onClick={() => setRows([...rows, newRow()])}>
              + Thêm dòng
            </Button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-[13px]">
          <Switch
            checked={preferWeak}
            onChange={(next) => {
              setPreferWeak(next);
              setPreview(null);
              setPicked([]);
            }}
            label="Ưu tiên câu hay sai"
          />
          Ưu tiên câu hay sai
        </label>

        <section aria-label="Tổng số câu" className="rounded-md bg-surface-2 p-3 text-[12px]" data-testid="totals">
          <p className="font-semibold">Tổng: {totals.total} câu</p>
          <p className="text-muted">
            {LEVELS.map((level) => `${level} ${totals.byLevel[level]}`).join(" · ")}
          </p>
          <p className="text-muted">
            {Object.entries(totals.byTopic)
              .filter(([id]) => Number(id) > 0)
              .map(([id, count]) => `${topicName(Number(id))} ${count}`)
              .join(" · ") || "—"}
          </p>
          {dups.length > 0 ? <p role="alert" className="text-danger">Mỗi cặp chủ đề và level chỉ được xuất hiện một lần.</p> : null}
        </section>

        <Button size="sm" disabled={!valid || previewMutation.isPending} loading={previewMutation.isPending} onClick={() => previewMutation.mutate()}>
          Xem trước
        </Button>
        <ErrorNote error={previewMutation.error} />

        {shortages.length > 0 ? (
          <div role="alert" className="rounded-md border border-danger p-3 text-[12px] text-danger">
            <p className="font-semibold">Không đủ câu đã xuất bản. Hệ thống không bù từ level hay chủ đề khác.</p>
            <ul className="list-disc pl-5">
              {shortages.map((shortage) => (
                <li key={`${shortage.topic_id}:${shortage.level}`}>
                  {topicName(shortage.topic_id)} · {shortage.level}: thiếu {shortage.missing} câu
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {createShortages.length > 0 ? (
          <div role="alert" className="rounded-md border border-danger p-3 text-[12px] text-danger">
            <p className="font-semibold">Server báo thiếu câu:</p>
            <ul className="list-disc pl-5">
              {createShortages.map((shortage) => (
                <li key={`${shortage.topic_id}:${shortage.level}`}>
                  {topicName(shortage.topic_id)} · {shortage.level}: cần {shortage.requested}, có {shortage.available}, thiếu {shortage.missing}
                </li>
              ))}
            </ul>
          </div>
        ) : create.error ? (
          <p role="alert" className="text-[12px] text-danger">{messageFor(create.error)}</p>
        ) : null}

        <Button
          size="sm"
          disabled={!preview || blocked || picked.length === 0 || title.trim() === "" || title.length > 200 || create.isPending}
          loading={create.isPending}
          onClick={() => create.mutate()}
        >
          Tạo đề nháp
        </Button>
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <ExamPreview
          items={picked}
          topicName={topicName}
          onReplace={(item) => replace.mutate(item)}
          replacing={replace.isPending}
          replaceFailed={Boolean(replace.error)}
        />
      </section>
    </div>
  );
}
