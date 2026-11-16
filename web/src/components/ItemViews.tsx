import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../api/endpoints";
import { ApiError, messageFor } from "../api/errors";
import type { AdminItem } from "../api/types";
import { LEVELS, type Level } from "../lib/levels";
import { Button, Field, inputClass } from "./ui";

function str(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

/** One-line human summary of an item's content, by kind. */
export function itemTitle(item: Pick<AdminItem, "kind" | "content">): string {
  const c = item.content as Record<string, unknown>;
  if (item.kind === "vocab") return `${str(c, "word")} (${str(c, "part_of_speech")})`;
  if (item.kind === "question") return str(c, "prompt");
  return str(c, "front");
}

export function ItemPreview({ item }: { item: AdminItem }) {
  const c = item.content as Record<string, unknown>;
  if (item.kind === "question") {
    const options = Array.isArray(c.options) ? (c.options as string[]) : [];
    return (
      <div className="grid gap-1 text-sm">
        <ul className="list-disc pl-5">
          {options.map((option) => (
            <li key={option} className={option === c.answer ? "font-semibold text-ok" : ""}>
              {option}
              {option === c.answer ? " (đáp án)" : ""}
            </li>
          ))}
        </ul>
        {str(c, "explanation") ? <p className="text-muted">{str(c, "explanation")}</p> : null}
      </div>
    );
  }
  if (item.kind === "vocab") {
    return (
      <p className="text-sm">
        {str(c, "ipa")} {str(c, "meaning")}
      </p>
    );
  }
  return <p className="text-sm">{str(c, "back")}</p>;
}

/** Edits level and the raw content JSON; the server validates content by kind. */
export function ItemEditor({ item, onDone }: { item: AdminItem; onDone: () => void }) {
  const client = useQueryClient();
  const [level, setLevel] = useState<Level>(item.level as Level);
  const [text, setText] = useState(() => JSON.stringify(item.content, null, 2));
  const [parseError, setParseError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const content = JSON.parse(text) as Record<string, unknown>;
      return adminApi.patchItem(item.id, { level, content, force: false });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
      onDone();
    },
  });

  const submit = () => {
    try {
      JSON.parse(text);
    } catch {
      setParseError("JSON không hợp lệ.");
      return;
    }
    setParseError(null);
    save.mutate();
  };

  const serverError =
    save.error instanceof ApiError ? messageFor(save.error) : save.error ? "Không lưu được." : null;

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <Field label="Level">
        <select
          className={inputClass}
          value={level}
          onChange={(e) => setLevel(e.target.value as Level)}
        >
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </Field>
      <Field label="Nội dung (JSON)" hint="Loại item không đổi được. Server kiểm tra theo kind.">
        <textarea
          className={`${inputClass} font-mono text-sm`}
          rows={10}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
      </Field>
      {parseError || serverError ? (
        <p role="alert" className="text-danger">
          {parseError ?? serverError}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button onClick={submit} disabled={save.isPending}>
          Lưu
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Hủy
        </Button>
      </div>
    </div>
  );
}

export function ItemRow({
  item,
  topicName,
  actions,
}: {
  item: AdminItem;
  topicName: string;
  actions: ("edit" | "publish" | "archive")[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
  const publish = useMutation({
    mutationFn: () => adminApi.publishItem(item.id),
    onSuccess: refresh,
  });
  const archive = useMutation({
    mutationFn: () => adminApi.archiveItem(item.id),
    onSuccess: refresh,
  });
  const error = publish.error ?? archive.error;

  return (
    <article className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          #{item.id} · {item.kind} · {item.level} · {topicName} · {item.status}
        </p>
        <div className="flex gap-2">
          {actions.includes("edit") ? (
            <Button variant="secondary" className="min-h-9" onClick={() => setEditing(!editing)}>
              Sửa
            </Button>
          ) : null}
          {actions.includes("publish") && item.status !== "published" ? (
            <Button
              className="min-h-9"
              disabled={publish.isPending}
              onClick={() => publish.mutate()}
            >
              Xuất bản
            </Button>
          ) : null}
          {actions.includes("archive") && item.status !== "archived" ? (
            <Button
              variant="danger"
              className="min-h-9"
              disabled={archive.isPending}
              onClick={() => archive.mutate()}
            >
              {item.status === "draft" ? "Bỏ" : "Lưu trữ"}
            </Button>
          ) : null}
        </div>
      </header>
      <p className="font-semibold">{itemTitle(item)}</p>
      <ItemPreview item={item} />
      {error ? (
        <p role="alert" className="text-danger">
          {messageFor(error)}
        </p>
      ) : null}
      {editing ? <ItemEditor item={item} onDone={() => setEditing(false)} /> : null}
    </article>
  );
}
