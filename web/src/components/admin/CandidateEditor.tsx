import { adminApi } from "../../api/endpoints";
import type { AdminQuestion, Candidate } from "../../api/types";
import type { CandidateDraft } from "../../lib/candidates";
import type { Level } from "../../lib/levels";
import { defaultMastery, legacyFormat } from "../../lib/questionForm";
import { QuestionEditor } from "./QuestionEditor";

function asQuestion(candidate: Candidate, topicId: number): AdminQuestion {
  const now = new Date().toISOString();
  const format = legacyFormat(candidate.kind, candidate.content);
  return {
    id: candidate.id,
    topic_id: topicId,
    concept_id: 0,
    concept_title: "",
    format,
    mastery_level: defaultMastery(format),
    level: candidate.level,
    content: candidate.content,
    status: candidate.status,
    content_hash: candidate.content_hash,
    source_id: null,
    created_at: now,
    updated_at: now,
  };
}

export function CandidateEditor({
  jobId,
  topicId,
  candidate,
  onSaved,
  onDiscard,
  draft,
  onDraft,
  onOpenQuestion,
}: {
  jobId: number;
  topicId: number;
  candidate: Candidate;
  onSaved: (candidate: Candidate) => void;
  onDiscard: () => void;
  draft?: CandidateDraft;
  onDraft?: (draft: CandidateDraft) => void;
  onOpenQuestion?: (questionId: number) => void;
}) {
  let saved: Candidate | null = null;
  return (
    <QuestionEditor
      key={candidate.id}
      question={asQuestion(candidate, topicId)}
      candidateMode
      excludeQuestionId={null}
      savedMessage="Đã lưu bản nháp"
      onDiscard={onDiscard}
      onOpenQuestion={onOpenQuestion}
      initialLevel={draft?.level as Level | undefined}
      initialContent={draft?.content}
      onDraft={onDraft ? (level, content) => onDraft({ level, content }) : undefined}
      saveOverride={async ({ level, content }) => {
        const stored = candidate.kind === "question"
          ? { ...content, type: legacyFormat(candidate.kind, content) }
          : content;
        const next = await adminApi.patchCandidate(jobId, candidate.id, { level, content: stored });
        saved = next;
        return asQuestion(next, topicId);
      }}
      onSaved={() => {
        if (saved) onSaved(saved);
      }}
    />
  );
}
