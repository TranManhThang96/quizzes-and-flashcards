import { adminApi } from "../../api/endpoints";
import type { AdminItem, Candidate } from "../../api/types";
import type { CandidateDraft } from "../../lib/candidates";
import type { Level } from "../../lib/levels";
import { ItemEditor } from "./ItemEditor";

function asItem(candidate: Candidate, topicId: number): AdminItem {
  const now = new Date().toISOString();
  return {
    id: candidate.id,
    topic_id: topicId,
    level: candidate.level,
    kind: candidate.kind,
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
  onOpenItem,
}: {
  jobId: number;
  topicId: number;
  candidate: Candidate;
  onSaved: (candidate: Candidate) => void;
  onDiscard: () => void;
  draft?: CandidateDraft;
  onDraft?: (draft: CandidateDraft) => void;
  onOpenItem?: (itemId: number) => void;
}) {
  return (
    <ItemEditor
      key={candidate.id}
      item={asItem(candidate, topicId)}
      excludeItemId={null}
      savedMessage="Đã lưu bản nháp"
      onDiscard={onDiscard}
      onOpenItem={onOpenItem}
      initialLevel={draft?.level as Level | undefined}
      initialContent={draft?.content}
      onDraft={onDraft ? (level, content) => onDraft({ level, content }) : undefined}
      saveOverride={async ({ level, content }) => {
        const next = await adminApi.patchCandidate(jobId, candidate.id, { level, content });
        return next as unknown as AdminItem;
      }}
      onSaved={(next) => onSaved(next as unknown as Candidate)}
    />
  );
}
