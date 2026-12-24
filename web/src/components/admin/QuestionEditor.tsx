import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import { ApiError, messageFor } from "../../api/errors";
import type { AdminQuestion, DuplicateMatch, DuplicateResult } from "../../api/types";
import { LEVELS, type Level } from "../../lib/levels";
import { MASTERY_LEVELS, masteryLabel, type MasteryLevel } from "../../lib/mastery";
import {
  FORMATS,
  defaultMastery,
  emptyContent,
  validateContent,
  type Format,
  type FormErrors,
} from "../../lib/questionForm";
import { questionTitle } from "../../lib/questionText";
import { formatLabel } from "../../lib/status";
import { Button } from "../ui/button";
import { Input, Select, Textarea } from "../ui/field";
import { useConfirm } from "../ui/Confirm";
import { useToast } from "../ui/Toast";
import { DuplicatePanel } from "./DuplicatePanel";
import { QuestionFields } from "./QuestionFields";

type Content = Record<string, unknown>;
type Tab = "form" | "json";

export interface SaveQuestionInput {
  level: Level;
  mastery_level: MasteryLevel;
  concept_id: number | null;
  concept?: { title: string; summary: string };
  content: Content;
  force: boolean;
}

function matchesFrom(error: unknown): DuplicateMatch[] {
  if (!(error instanceof ApiError) || typeof error.detail !== "object" || error.detail === null) return [];
  if (!("matches" in error.detail)) return [];
  return Array.isArray(error.detail.matches) ? (error.detail.matches as DuplicateMatch[]) : [];
}

export function QuestionEditor({
  question,
  onSaved,
  onOpenQuestion,
  saveOverride,
  excludeQuestionId,
  savedMessage = "Đã lưu câu hỏi",
  onDiscard,
  initialLevel,
  initialMastery,
  initialContent,
  onDraft,
  candidateMode = false,
  createTopicId,
}: {
  question: AdminQuestion;
  onSaved: (question: AdminQuestion) => void;
  onOpenQuestion?: (questionId: number) => void;
  saveOverride?: (input: SaveQuestionInput) => Promise<AdminQuestion>;
  excludeQuestionId?: number | null;
  savedMessage?: string;
  onDiscard?: () => void;
  initialLevel?: Level;
  initialMastery?: MasteryLevel;
  initialContent?: Record<string, unknown>;
  onDraft?: (level: Level, content: Content) => void;
  candidateMode?: boolean;
  createTopicId?: number;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const creating = question.id === 0;
  const [format, setFormat] = useState<Format>(question.format as Format);
  const [level, setLevel] = useState<Level>(initialLevel ?? (question.level as Level));
  const [mastery, setMastery] = useState<MasteryLevel>(
    initialMastery ?? (Math.min(4, Math.max(1, question.mastery_level)) as MasteryLevel),
  );
  const [conceptId, setConceptId] = useState<number | null>(question.concept_id || null);
  const [conceptTitle, setConceptTitle] = useState("");
  const [conceptSummary, setConceptSummary] = useState("");
  const [content, setContent] = useState<Content>(() => ({ ...(initialContent ?? question.content) }));
  const [tab, setTab] = useState<Tab>("form");
  const [json, setJson] = useState(() => JSON.stringify(initialContent ?? question.content, null, 2));
  const [errors, setErrors] = useState<FormErrors>({});
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const [blocked, setBlocked] = useState(false);

  const topicId = createTopicId ?? question.topic_id;
  const concepts = useQuery({
    queryKey: qk.admin.concepts({ topic_id: topicId, limit: 200 }),
    queryFn: () => adminApi.concepts({ topic_id: topicId, limit: 200 }),
    enabled: !candidateMode,
  });

  const save = useMutation({
    mutationFn: async (force: boolean): Promise<AdminQuestion> => {
      const conceptDraft =
        !candidateMode && conceptId === null
          ? { title: conceptTitle.trim(), summary: conceptSummary.trim() }
          : undefined;
      if (saveOverride) {
        return saveOverride({
          level,
          mastery_level: mastery,
          concept_id: conceptId,
          concept: conceptDraft,
          content,
          force,
        });
      }
      if (creating) {
        return adminApi.createQuestion({
          topic_id: topicId,
          ...(conceptDraft ? { concept: conceptDraft } : { concept_id: conceptId }),
          format,
          mastery_level: mastery,
          level,
          content,
          force,
        });
      }
      if (!candidateMode && conceptId === null) {
        const created = await adminApi.createConcept({
          topic_id: topicId,
          title: conceptTitle.trim(),
          summary: conceptSummary.trim(),
        });
        try {
          return await adminApi.patchQuestion(question.id, {
            level,
            mastery_level: mastery,
            concept_id: created.id,
            content,
            force,
          });
        } catch (error) {
          try {
            await adminApi.deleteConcept(created.id);
          } catch {
            // Keep the patch error visible even if cleanup of the empty concept fails.
          }
          throw error;
        }
      }
      return adminApi.patchQuestion(question.id, {
        level,
        mastery_level: mastery,
        ...(conceptId !== null ? { concept_id: conceptId } : {}),
        content,
        force,
      });
    },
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
  }, [content, level, mastery, conceptId]);

  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;

  useEffect(() => {
    onDraftRef.current?.(level, content);
  }, [level, content]);

  const changeFormat = (next: Format) => {
    setFormat(next);
    if (candidateMode) {
      setContent((current) => ({ ...current, type: next }));
    } else if (creating) {
      setContent(emptyContent(next));
      setMastery(Math.max(1, Math.min(4, defaultMastery(next))) as MasteryLevel);
    }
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
    const found = validateContent(format, content);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (!candidateMode && !creating && conceptId === null && !conceptTitle.trim()) {
      toast.show("Chọn khái niệm hoặc nhập tên khái niệm mới", "danger");
      return;
    }
    if (!candidateMode && creating && conceptId === null && !conceptTitle.trim()) {
      toast.show("Chọn khái niệm hoặc nhập tên khái niệm mới", "danger");
      return;
    }
    let check: DuplicateResult;
    try {
      check = await adminApi.checkDuplicate({
        topic_id: topicId,
        format,
        content,
        exclude_question_id: candidateMode || creating ? undefined : excludeQuestionId ?? question.id,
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

  const chooseFormat = candidateMode
    ? format === "mcq" || format === "true_false"
    : creating;
  const formatOptions = candidateMode ? (["mcq", "true_false"] as Format[]) : FORMATS;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[13px] font-medium" title={questionTitle(question)}>
          {creating ? "Câu hỏi mới" : `#${question.id} · ${questionTitle(question)}`}
        </p>
        <div className="flex gap-1" role="tablist" aria-label="Chế độ sửa">
          <Button size="sm" variant={tab === "form" ? "primary" : "secondary"} role="tab" aria-selected={tab === "form"} onClick={() => setTab("form")}>Biểu mẫu</Button>
          <Button size="sm" variant={tab === "json" ? "primary" : "secondary"} role="tab" aria-selected={tab === "json"} onClick={() => { setJson(JSON.stringify(content, null, 2)); setJsonError(null); setTab("json"); }}>JSON</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Định dạng</span>
          {chooseFormat ? (
            <Select
              value={format}
              onChange={(event) => changeFormat(event.target.value as Format)}
            >
              {formatOptions.map((entry) => (
                <option key={entry} value={entry}>{formatLabel(entry)}</option>
              ))}
            </Select>
          ) : (
            <span className="inline-flex h-10 items-center rounded-md border border-line bg-surface-2 px-3 text-[13px]">
              {formatLabel(format)}
            </span>
          )}
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Level</span>
          <Select value={level} onChange={(event) => setLevel(event.target.value as Level)}>
            {LEVELS.map((entry) => <option key={entry}>{entry}</option>)}
          </Select>
        </label>
        {candidateMode ? null : (
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Mức làm chủ</span>
            <Select value={mastery} onChange={(event) => setMastery(Number(event.target.value) as MasteryLevel)}>
              {MASTERY_LEVELS.map((entry) => <option key={entry} value={entry}>{masteryLabel(entry)}</option>)}
            </Select>
          </label>
        )}
      </div>

      {candidateMode ? null : (
        <div className="grid gap-2">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Khái niệm</span>
            <Select
              value={conceptId === null ? "" : String(conceptId)}
              onChange={(event) => setConceptId(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">+ Khái niệm mới…</option>
              {concepts.data?.map((concept) => (
                <option key={concept.id} value={concept.id}>{concept.title}</option>
              ))}
            </Select>
          </label>
          {conceptId === null ? (
            <div className="grid gap-2 rounded-md border border-line p-2">
              <Input aria-label="Tên khái niệm mới" placeholder="Tên khái niệm" value={conceptTitle} onChange={(event) => setConceptTitle(event.target.value)} />
              <Textarea aria-label="Tóm tắt khái niệm mới" placeholder="Tóm tắt (không bắt buộc)" value={conceptSummary} onChange={(event) => setConceptSummary(event.target.value)} />
              {concepts.data?.some((c) => c.title.trim().toLowerCase() === conceptTitle.trim().toLowerCase()) ? (
                <p role="status" className="text-[12px] text-warn">Đã có khái niệm trùng tên trong chủ đề này — vẫn có thể tạo hoặc chọn khái niệm có sẵn.</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {tab === "json" ? (
        <div className="grid gap-2">
          <Textarea aria-label="Nội dung JSON" className="min-h-64 font-mono text-[12px]" spellCheck={false} value={json} onChange={(event) => setJson(event.target.value)} />
          {jsonError ? <p role="alert" className="text-[12px] text-danger">{jsonError}</p> : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={applyJson}>Áp dụng</Button>
            <Button size="sm" variant="secondary" onClick={() => setTab("form")}>Quay lại</Button>
          </div>
        </div>
      ) : (
        <QuestionFields format={format} content={content} errors={errors} onChange={setContent} />
      )}

      {matches.length > 0 ? <DuplicatePanel matches={matches} blocking={blocked} onOpen={(id) => onOpenQuestion?.(id)} /> : null}
      {save.error && matches.length === 0 ? <p role="alert" className="text-[12px] text-danger">{messageFor(save.error)}</p> : null}

      <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
        {onDiscard ? <Button size="sm" variant="secondary" className="mr-auto" onClick={onDiscard} disabled={save.isPending}>Bỏ câu này</Button> : null}
        <Button size="sm" variant="secondary" onClick={() => { setContent({ ...(initialContent ?? question.content) }); setLevel(initialLevel ?? (question.level as Level)); setMastery(initialMastery ?? (Math.min(4, Math.max(1, question.mastery_level)) as MasteryLevel)); }} disabled={save.isPending}>Hoàn tác</Button>
        <Button size="sm" loading={save.isPending} disabled={blocked} onClick={() => void attemptSave()}>Lưu</Button>
      </div>
    </div>
  );
}
