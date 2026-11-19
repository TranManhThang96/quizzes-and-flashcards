import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../api/endpoints";
import { messageFor, shortagesOf } from "../api/errors";
import type { AdminExamDetail, AdminItem, ExamPreview } from "../api/types";
import {
  duplicateKeys,
  rowsAreValid,
  shortagesFromPreview,
  totalsOf,
  type BuildRow,
} from "../lib/examBuilder";
import { LEVELS, type Level } from "../lib/levels";
import { itemTitle } from "../lib/itemText";
import { Button, Card, ErrorNote, Field, inputClass } from "./ui";

/** Rows shown as strings so a half-typed count never becomes NaN in state. */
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
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const topicName = (id: number) => topics.data?.find((t) => t.id === id)?.name ?? `#${id}`;

  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [preferWeak, setPreferWeak] = useState(false);
  // `picked` is the working item list once a preview exists; replacing one question edits it.
  const [preview, setPreview] = useState<ExamPreview | null>(null);
  const [picked, setPicked] = useState<AdminItem[]>([]);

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
      const same = exam.items.length === ids.length && exam.items.every((item, i) => item.id === ids[i]);
      // The server re-drew the questions on create; apply the admin's previewed list.
      return same ? exam : adminApi.patchExam(exam.id, { item_ids: ids });
    },
    onSuccess: (exam) => {
      void client.invalidateQueries({ queryKey: qk.admin.exams });
      onCreated(exam);
    },
  });

  const replace = useMutation({
    mutationFn: async (item: AdminItem) => {
      // Same topic + level, not already picked. A draw bigger than the pool shows every candidate.
      const rowLevel = item.level as Level;
      const pool = await adminApi.items({
        status: "published",
        kind: "question",
        topic_id: item.topic_id,
        level: rowLevel,
        limit: 200,
      });
      const used = new Set(picked.map((p) => p.id));
      const candidates = pool.filter((p) => !used.has(p.id));
      if (candidates.length === 0) throw new Error("none");
      const choice = candidates[Math.floor(Math.random() * candidates.length)]!;
      return { old: item.id, choice };
    },
    onSuccess: ({ old, choice }) =>
      setPicked((current) => current.map((p) => (p.id === old ? choice : p))),
  });

  const patchRow = (key: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setPreview(null);
    setPicked([]);
  };

  const shortages = preview ? shortagesFromPreview(preview.lines) : [];
  const createShortages = shortagesOf(create.error);
  const blocked = shortages.length > 0 || createShortages.length > 0;

  return (
    <Card className="grid gap-4">
      <Field label="Tiêu đề đề kiểm tra">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted">
            <tr>
              <th className="p-1">Chủ đề</th>
              <th className="p-1">Level</th>
              <th className="p-1">Số câu</th>
              <th className="p-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td className="p-1">
                  <select
                    aria-label="Chủ đề của dòng"
                    className={inputClass}
                    value={row.topic_id}
                    onChange={(e) => patchRow(row.key, { topic_id: e.target.value })}
                  >
                    <option value="">Chọn chủ đề</option>
                    {topics.data?.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-1">
                  <select
                    aria-label="Level của dòng"
                    className={inputClass}
                    value={row.level}
                    onChange={(e) => patchRow(row.key, { level: e.target.value as Level })}
                  >
                    {LEVELS.map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                </td>
                <td className="p-1">
                  <input
                    aria-label="Số câu của dòng"
                    className={`${inputClass} w-24`}
                    inputMode="numeric"
                    value={row.count}
                    onChange={(e) => patchRow(row.key, { count: e.target.value })}
                  />
                </td>
                <td className="p-1">
                  <Button
                    variant="ghost"
                    disabled={rows.length === 1}
                    onClick={() => {
                      setRows(rows.filter((r) => r.key !== row.key));
                      setPreview(null);
                      setPicked([]);
                    }}
                  >
                    Xóa dòng
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <Button
          variant="secondary"
          disabled={rows.length >= 50}
          onClick={() => setRows([...rows, newRow()])}
        >
          Thêm dòng
        </Button>
      </div>

      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={preferWeak}
          onChange={(e) => {
            setPreferWeak(e.target.checked);
            setPreview(null);
            setPicked([]);
          }}
        />
        Ưu tiên câu hay sai (theo tỷ lệ sai toàn hệ thống)
      </label>

      <section aria-label="Tổng số câu" className="rounded-xl bg-accent-soft p-3 text-sm" data-testid="totals">
        <p className="font-semibold">Tổng: {totals.total} câu</p>
        <p>
          Theo level:{" "}
          {LEVELS.map((l) => `${l} ${totals.byLevel[l]}`).join(" · ")}
        </p>
        <p>
          Theo chủ đề:{" "}
          {Object.entries(totals.byTopic)
            .filter(([id]) => Number(id) > 0)
            .map(([id, n]) => `${topicName(Number(id))} ${n}`)
            .join(" · ") || "—"}
        </p>
        {dups.length > 0 ? (
          <p role="alert" className="text-danger">
            Mỗi cặp chủ đề và level chỉ được xuất hiện một lần.
          </p>
        ) : null}
      </section>

      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid || previewMutation.isPending} onClick={() => previewMutation.mutate()}>
          {previewMutation.isPending ? "Đang bốc câu…" : "Xem trước"}
        </Button>
      </div>
      <ErrorNote error={previewMutation.error} />

      {shortages.length > 0 ? (
        <div role="alert" className="rounded-xl border border-danger p-3 text-danger">
          <p className="font-semibold">Không đủ câu đã xuất bản. Hệ thống không bù từ level hay chủ đề khác.</p>
          <ul className="list-disc pl-5">
            {shortages.map((s) => (
              <li key={`${s.topic_id}:${s.level}`}>
                {topicName(s.topic_id)} · {s.level}: thiếu {s.missing} câu
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview ? (
        <div className="grid gap-2">
          <p className="font-semibold">Bản xem trước: {picked.length} câu</p>
          <ol className="grid gap-2">
            {picked.map((item, index) => (
              <li key={item.id} className="flex items-start justify-between gap-2 rounded-xl border border-line p-3">
                <span>
                  <span className="text-sm text-muted">
                    {index + 1}. {topicName(item.topic_id)} · {item.level}
                  </span>
                  <span className="block">{itemTitle(item)}</span>
                </span>
                <Button
                  variant="secondary"
                  className="min-h-9 shrink-0"
                  disabled={replace.isPending}
                  onClick={() => replace.mutate(item)}
                >
                  Đổi câu
                </Button>
              </li>
            ))}
          </ol>
          {replace.error ? (
            <p role="alert" className="text-danger">
              Không còn câu nào khác cùng chủ đề và level để thay.
            </p>
          ) : null}
        </div>
      ) : null}

      {createShortages.length > 0 ? (
        <div role="alert" className="rounded-xl border border-danger p-3 text-danger">
          <p className="font-semibold">Server báo thiếu câu:</p>
          <ul className="list-disc pl-5">
            {createShortages.map((s) => (
              <li key={`${s.topic_id}:${s.level}`}>
                {topicName(s.topic_id)} · {s.level}: cần {s.requested}, có {s.available}, thiếu {s.missing}
              </li>
            ))}
          </ul>
        </div>
      ) : create.error ? (
        <p role="alert" className="text-danger">
          {messageFor(create.error)}
        </p>
      ) : null}

      <Button
        disabled={
          !preview ||
          blocked ||
          picked.length === 0 ||
          title.trim() === "" ||
          title.length > 200 ||
          create.isPending
        }
        onClick={() => create.mutate()}
      >
        {create.isPending ? "Đang tạo…" : "Tạo đề nháp"}
      </Button>
    </Card>
  );
}
