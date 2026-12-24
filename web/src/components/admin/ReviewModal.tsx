import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import { ApiError, messageFor } from "../../api/errors";
import type { Candidate, Job } from "../../api/types";
import { legacyFormat } from "../../lib/questionForm";
import { questionTitle } from "../../lib/questionText";
import { buildCommitItems, type CandidateDraft } from "../../lib/candidates";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { useConfirm } from "../ui/Confirm";
import { EmptyState } from "./EmptyState";
import { CandidateEditor } from "./CandidateEditor";
import { QuestionDrawer } from "./QuestionDrawer";

function identicalMatches(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 422) return false;
  if (typeof error.detail !== "object" || error.detail === null) return false;
  return Array.isArray((error.detail as { matches?: unknown }).matches);
}

export function ReviewModal({
  job,
  open,
  onClose,
}: {
  job: Job | null;
  open: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const jobId = job?.id ?? 0;
  const query = useQuery({
    queryKey: ["admin", "candidates", jobId],
    queryFn: () => adminApi.candidates(jobId),
    enabled: open && job !== null,
  });
  const [publish, setPublish] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [forced, setForced] = useState<Set<number>>(new Set());
  const [activeId, setActiveId] = useState<number | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [drafts, setDrafts] = useState<Map<number, CandidateDraft>>(new Map());
  const [viewQuestionId, setViewQuestionId] = useState<number | null>(null);
  const initialized = useRef(false);

  const candidates = query.data ?? [];
  const active = candidates.find((candidate) => candidate.id === activeId) ?? candidates[0] ?? null;
  const activeIdForDraft = active?.id ?? null;

  useEffect(() => {
    // Seed the selection once per open. Candidate edits replace query data and
    // must not wipe the boxes the admin already ticked.
    if (!open) {
      initialized.current = false;
      return;
    }
    if (!query.data || initialized.current) return;
    initialized.current = true;
    setSelected(new Set(query.data.filter((candidate) => !candidate.blocking).map((candidate) => candidate.id)));
    setActiveId(query.data.find((candidate) => !candidate.blocking)?.id ?? query.data[0]?.id ?? null);
    setPublish(false);
    setForced(new Set());
    setDrafts(new Map());
  }, [open, query.data]);

  const rememberDraft = useCallback((id: number, draft: CandidateDraft) => {
    setDrafts((current) => {
      const existing = current.get(id);
      if (existing && existing.level === draft.level && existing.content === draft.content) {
        return current;
      }
      const next = new Map(current);
      next.set(id, draft);
      return next;
    });
  }, []);

  const handleDraft = useCallback((draft: CandidateDraft) => {
    if (activeIdForDraft !== null) rememberDraft(activeIdForDraft, draft);
  }, [activeIdForDraft, rememberDraft]);

  const commit = useMutation({
    mutationFn: (forcedIds: ReadonlySet<number>) =>
      adminApi.commitJob(jobId, {
        publish,
        items: buildCommitItems(candidates, selected, forcedIds, drafts),
      }),
    onSuccess: (result) => {
      toast.show(
        `Đã lưu ${result.saved} câu, bỏ ${result.skipped.length} câu trùng`,
        result.skipped.length > 0 ? "warn" : "ok",
      );
      void client.invalidateQueries({ queryKey: qk.admin.questionsAll });
      void client.invalidateQueries({ queryKey: qk.admin.conceptsAll });
      void client.invalidateQueries({ queryKey: ["admin", "jobs"] });
      void client.invalidateQueries({ queryKey: ["admin", "overview"] });
      onClose();
    },
    onError: (error) => {
      if (identicalMatches(error)) {
        setForced(new Set(selected));
        toast.show("Có câu tương tự câu đã có. Bấm Lưu lần nữa để giữ.", "warn");
        return;
      }
      toast.show(messageFor(error), "danger");
    },
  });

  const discard = async () => {
    if (!active) return;
    const ok = await confirm({
      title: `Bỏ bản nháp #${active.id}?`,
      body: questionTitle({ format: legacyFormat(active.kind, active.content), content: active.content }),
      confirmLabel: "Bỏ câu",
      tone: "danger",
    });
    if (!ok) return;
    setDiscarding(true);
    try {
      await adminApi.discardCandidate(jobId, active.id);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(active.id);
        return next;
      });
      toast.show("Đã bỏ bản nháp", "muted");
      await client.invalidateQueries({ queryKey: ["admin", "candidates", jobId] });
    } catch (error) {
      toast.show(messageFor(error), "danger");
    } finally {
      setDiscarding(false);
    }
  };

  const toggle = (candidate: Candidate, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(candidate.id);
      else next.delete(candidate.id);
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Duyệt job #${jobId}`}
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={publish} onChange={(event) => setPublish(event.target.checked)} />
            Xuất bản ngay
          </label>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
          <Button
            size="sm"
            disabled={selected.size === 0 || commit.isPending || candidates.length === 0}
            loading={commit.isPending}
            onClick={() => commit.mutate(forced)}
          >
            Lưu {selected.size} câu
          </Button>
        </>
      }
    >
      {query.isPending ? <p role="status" className="p-6 text-center text-muted">Đang tải bản nháp…</p> : null}
      {query.error ? <p role="alert" className="text-danger">{messageFor(query.error)}</p> : null}
      {query.data && candidates.length === 0 ? (
        <EmptyState title="Không còn câu nào" body="Tất cả candidate đã được xử lý." />
      ) : null}
      <div className="grid h-[70vh] grid-cols-[380px_1fr] gap-4">
        <ol className="overflow-auto border-r border-line pr-2">
          {candidates.map((candidate) => {
            const similar = candidate.similar?.[0];
            return (
              <li key={candidate.id} className={`flex items-start gap-2 border-b border-line p-2 ${active?.id === candidate.id ? "bg-accent-soft" : ""}`}>
                <input
                  type="checkbox"
                  aria-label={`Chọn câu ${candidate.id}`}
                  checked={selected.has(candidate.id)}
                  onChange={(event) => toggle(candidate, event.target.checked)}
                  className="mt-1 h-4 w-4"
                />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setActiveId(candidate.id)}>
                  <span className="flex flex-wrap items-center gap-1 text-[12px] text-muted">
                    #{candidate.id}
                    <Badge tone="muted">{candidate.level}</Badge>
                    {candidate.blocking ? (
                      <Badge tone="danger">Trùng câu đã có</Badge>
                    ) : similar ? (
                      <Badge tone="warn">Giống {Math.round(similar.similarity * 100)}%</Badge>
                    ) : null}
                  </span>
                  <span className="block truncate">
                    {questionTitle({ format: legacyFormat(candidate.kind, candidate.content), content: candidate.content })}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="overflow-auto" aria-busy={discarding}>
          {active && job ? (
            <CandidateEditor
              jobId={job.id}
              topicId={job.topic_id}
              candidate={active}
              draft={drafts.get(active.id)}
              onDraft={handleDraft}
              onOpenQuestion={setViewQuestionId}
              onDiscard={() => void discard()}
              onSaved={(next) => {
                client.setQueryData(["admin", "candidates", jobId], (old: Candidate[] | undefined) =>
                  old?.map((candidate) => (candidate.id === next.id ? next : candidate)) ?? old,
                );
              }}
            />
          ) : null}
        </div>
      </div>
      {commit.error && !identicalMatches(commit.error) ? (
        <p role="alert" className="mt-2 text-[12px] text-danger">{messageFor(commit.error)}</p>
      ) : null}
      <QuestionDrawer
        questionId={viewQuestionId}
        onClose={() => setViewQuestionId(null)}
        onOpenQuestion={setViewQuestionId}
      />
    </Modal>
  );
}
