import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { adminApi } from "../../api/endpoints";
import { ApiError, messageFor } from "../../api/errors";
import type { AdminItem, DuplicateMatch } from "../../api/types";
import { LEVELS, type Level } from "../../lib/levels";
import { removeOption, validateContent, type FormErrors } from "../../lib/itemForm";
import { itemTitle } from "../../lib/itemText";
import { Button } from "../ui/button";
import { Input, Select, Textarea } from "../ui/field";
import { useConfirm } from "../ui/Confirm";
import { useToast } from "../ui/Toast";
import { DuplicatePanel } from "./DuplicatePanel";

type Content = Record<string, unknown>;
type Tab = "form" | "json";

function asText(content: Content, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function asList(content: Content, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

function matchesFrom(error: unknown): DuplicateMatch[] {
  if (!(error instanceof ApiError) || typeof error.detail !== "object" || error.detail === null) return [];
  const matches = (error.detail as { matches?: unknown }).matches;
  return Array.isArray(matches) ? (matches as DuplicateMatch[]) : [];
}

export type SaveItem = (input: { level: Level; content: Content; force: boolean }) => Promise<AdminItem>;

export function ItemEditor({
  item,
  onSaved,
  onOpenItem,
  saveOverride,
  excludeItemId,
  savedMessage = "Đã lưu item",
  onDiscard,
  initialLevel,
  initialContent,
  onDraft,
}: {
  item: AdminItem;
  onSaved: (item: AdminItem) => void;
  onOpenItem?: (itemId: number) => void;
  /** Candidates reuse this form but PATCH a candidate instead of an item. */
  saveOverride?: SaveItem;
  /** Candidate ids are not item ids; suppress the exclude filter when absent. */
  excludeItemId?: number | null;
  savedMessage?: string;
  onDiscard?: () => void;
  initialLevel?: Level;
  initialContent?: Record<string, unknown>;
  /** Candidate review keeps drafts in the modal so switching rows loses nothing. */
  onDraft?: (level: Level, content: Record<string, unknown>) => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const [level, setLevel] = useState<Level>(initialLevel ?? (item.level as Level));
  const [content, setContent] = useState<Content>(() => ({ ...(initialContent ?? item.content) }));
  const [tab, setTab] = useState<Tab>("form");
  const [json, setJson] = useState(() => JSON.stringify(item.content, null, 2));
  const [errors, setErrors] = useState<FormErrors>({});
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const [blocked, setBlocked] = useState(false);

  const save = useMutation({
    mutationFn: (force: boolean) =>
      saveOverride
        ? saveOverride({ level, content, force })
        : adminApi.patchItem(item.id, { level, content, force }),
    onSuccess: (next) => {
      setMatches([]);
      setBlocked(false);
      toast.show(savedMessage);
      onSaved(next);
    },
    onError: (error) => {
      toast.show(messageFor(error), "danger");
      const found = matchesFrom(error);
      if (found.length > 0) {
        setMatches(found);
        setBlocked(found.some((match) => match.blocking));
      }
    },
  });

  useEffect(() => {
    setBlocked(false);
    setMatches([]);
  }, [content, level]);

  useEffect(() => {
    onDraft?.(level, content);
  }, [level, content, onDraft]);

  const set = (key: string, value: unknown) => setContent((current) => ({ ...current, [key]: value }));

  const setOption = (index: number, value: string) => {
    const options = asList(content, "options");
    const previous = options[index];
    options[index] = value;
    setContent((current) => ({
      ...current,
      options,
      ...(current["answer"] === previous ? { answer: value } : {}),
    }));
  };

  const moveOption = (index: number, delta: number) => {
    const options = asList(content, "options");
    const target = index + delta;
    if (target < 0 || target >= options.length) return;
    [options[index], options[target]] = [options[target]!, options[index]!];
    set("options", options);
  };

  const dropOption = (index: number) => {
    const result = removeOption(asList(content, "options"), asText(content, "answer"), index);
    setContent((current) => ({ ...current, options: result.options, answer: result.answer }));
  };

  const openJson = () => {
    setJson(JSON.stringify(content, null, 2));
    setJsonError(null);
    setTab("json");
  };

  const applyJson = () => {
    try {
      const parsed = JSON.parse(json) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Nội dung phải là một object JSON.");
      }
      setContent(parsed as Content);
      setJsonError(null);
      setTab("form");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "JSON không hợp lệ.");
    }
  };

  const attemptSave = async () => {
    if (tab === "json") {
      setJsonError("Chuyển về tab biểu mẫu (hoặc bấm Áp dụng) trước khi lưu.");
      return;
    }
    const found = validateContent(item.kind, content);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    let check: Awaited<ReturnType<typeof adminApi.checkDuplicate>>;
    try {
      check = await adminApi.checkDuplicate({
        topic_id: item.topic_id,
        level,
        kind: item.kind as "flashcard" | "vocab" | "question",
        content,
        ...(excludeItemId === null ? {} : { exclude_item_id: excludeItemId ?? item.id }),
      });
    } catch (error) {
      toast.show(messageFor(error), "danger");
      return;
    }
    const warnings = check.matches as unknown as DuplicateMatch[];
    if (check.blocking) {
      setMatches(warnings);
      setBlocked(true);
      return;
    }
    if (warnings.length > 0) {
      setMatches(warnings);
      setBlocked(false);
      const ok = await confirm({
        title: "Có câu tương tự",
        body: <DuplicatePanel matches={warnings} onOpen={() => {}} />,
        confirmLabel: "Vẫn lưu",
      });
      if (!ok) return;
      save.mutate(true);
      return;
    }
    save.mutate(false);
  };

  const fieldError = (key: string) => errors[key];

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[13px] font-medium" title={itemTitle(item)}>
          #{item.id} · {itemTitle(item)}
        </p>
        <div className="flex gap-1" role="tablist" aria-label="Chế độ sửa">
          <Button size="sm" variant={tab === "form" ? "primary" : "secondary"} role="tab" aria-selected={tab === "form"} onClick={() => setTab("form")}>
            Biểu mẫu
          </Button>
          <Button size="sm" variant={tab === "json" ? "primary" : "secondary"} role="tab" aria-selected={tab === "json"} onClick={openJson}>
            JSON
          </Button>
        </div>
      </div>

      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Level</span>
        <Select value={level} onChange={(event) => setLevel(event.target.value as Level)}>
          {LEVELS.map((entry) => (
            <option key={entry}>{entry}</option>
          ))}
        </Select>
      </label>

      {tab === "json" ? (
        <div className="grid gap-2">
          <Textarea
            aria-label="Nội dung JSON"
            className="min-h-64 font-mono text-[12px]"
            spellCheck={false}
            value={json}
            onChange={(event) => setJson(event.target.value)}
          />
          {jsonError ? <p role="alert" className="text-[12px] text-danger">{jsonError}</p> : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={applyJson}>Áp dụng</Button>
            <Button size="sm" variant="secondary" onClick={() => setTab("form")}>Quay lại</Button>
          </div>
        </div>
      ) : item.kind === "question" ? (
        <div className="grid gap-3">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Dạng câu</span>
            <Select value={asText(content, "type") || "mcq"} onChange={(event) => set("type", event.target.value)}>
              <option value="mcq">Trắc nghiệm</option>
              <option value="true_false">Đúng / Sai</option>
            </Select>
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Câu hỏi</span>
            <Textarea
              value={asText(content, "prompt")}
              invalid={Boolean(fieldError("prompt"))}
              hint={fieldError("prompt")}
              onChange={(event) => set("prompt", event.target.value)}
            />
          </label>
          <div className="grid gap-1">
            <span className="text-[13px] font-medium">Lựa chọn (chọn radio làm đáp án)</span>
            {asList(content, "options").map((option, index) => (
              <div key={index} className="flex items-center gap-1">
                <input
                  type="radio"
                  name={`answer-${item.id}`}
                  aria-label="Đáp án"
                  checked={asText(content, "answer") === option}
                  onChange={() => set("answer", option)}
                  className="h-4 w-4"
                />
                <Input
                  aria-label={`Lựa chọn ${index + 1}`}
                  className="h-8 min-h-8 text-[13px]"
                  value={option}
                  onChange={(event) => setOption(index, event.target.value)}
                />
                <Button size="sm" variant="secondary" aria-label="Lên" disabled={index === 0} onClick={() => moveOption(index, -1)}>
                  ↑
                </Button>
                <Button size="sm" variant="secondary" aria-label="Xuống" disabled={index === asList(content, "options").length - 1} onClick={() => moveOption(index, 1)}>
                  ↓
                </Button>
                <Button size="sm" variant="secondary" aria-label={`Xoá lựa chọn ${index + 1}`} onClick={() => dropOption(index)}>
                  ×
                </Button>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={asList(content, "options").length >= 8}
                onClick={() => set("options", [...asList(content, "options"), `Lựa chọn ${asList(content, "options").length + 1}`])}
              >
                + Thêm lựa chọn
              </Button>
              {fieldError("options") ? <span className="text-[12px] text-danger">{fieldError("options")}</span> : null}
            </div>
            {fieldError("answer") ? <span className="text-[12px] text-danger">{fieldError("answer")}</span> : null}
          </div>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Giải thích</span>
            <Textarea value={asText(content, "explanation")} onChange={(event) => set("explanation", event.target.value)} />
          </label>
        </div>
      ) : item.kind === "vocab" ? (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-[13px]">
              <span className="font-medium">Từ</span>
              <Input value={asText(content, "word")} invalid={Boolean(fieldError("word"))} hint={fieldError("word")} onChange={(event) => set("word", event.target.value)} />
            </label>
            <label className="grid gap-1 text-[13px]">
              <span className="font-medium">Từ loại</span>
              <Input value={asText(content, "part_of_speech")} invalid={Boolean(fieldError("part_of_speech"))} hint={fieldError("part_of_speech")} onChange={(event) => set("part_of_speech", event.target.value)} />
            </label>
          </div>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Nghĩa</span>
            <Textarea value={asText(content, "meaning")} invalid={Boolean(fieldError("meaning"))} hint={fieldError("meaning")} onChange={(event) => set("meaning", event.target.value)} />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">IPA</span>
            <Input value={asText(content, "ipa")} onChange={(event) => set("ipa", event.target.value)} />
          </label>
          <div className="grid gap-2">
            <span className="text-[13px] font-medium">Ví dụ</span>
            {asList(content, "examples").map((example, index) => (
              <div key={index} className="flex items-center gap-1">
                <Input
                  aria-label={`Ví dụ ${index + 1}`}
                  className="h-8 min-h-8 text-[13px]"
                  value={example}
                  onChange={(event) => {
                    const next = asList(content, "examples");
                    next[index] = event.target.value;
                    set("examples", next);
                  }}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Xoá ví dụ ${index + 1}`}
                  onClick={() => set("examples", asList(content, "examples").filter((_, position) => position !== index))}
                >
                  ×
                </Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" onClick={() => set("examples", [...asList(content, "examples"), ""])}>
              + Thêm ví dụ
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Mặt trước</span>
            <Input value={asText(content, "front")} invalid={Boolean(fieldError("front"))} hint={fieldError("front")} onChange={(event) => set("front", event.target.value)} />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Mặt sau</span>
            <Textarea value={asText(content, "back")} invalid={Boolean(fieldError("back"))} hint={fieldError("back")} onChange={(event) => set("back", event.target.value)} />
          </label>
        </div>
      )}

      {matches.length > 0 ? (
        <DuplicatePanel matches={matches} blocking={blocked} onOpen={(id) => onOpenItem?.(id)} />
      ) : null}
      {save.error && matches.length === 0 ? <p role="alert" className="text-[12px] text-danger">{messageFor(save.error)}</p> : null}

      <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
        {onDiscard ? (
          <Button size="sm" variant="secondary" className="mr-auto" onClick={onDiscard} disabled={save.isPending}>
            Bỏ câu này
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setContent({ ...item.content });
            setLevel(item.level as Level);
          }}
          disabled={save.isPending}
        >
          Hoàn tác
        </Button>
        <Button size="sm" loading={save.isPending} disabled={blocked} onClick={() => void attemptSave()}>
          Lưu
        </Button>
      </div>
    </div>
  );
}
