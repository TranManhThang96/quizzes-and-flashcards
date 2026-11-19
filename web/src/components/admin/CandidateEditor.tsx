import { adminApi } from "../../api/endpoints";
import type { AdminItem, Candidate } from "../../api/types";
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
}: {
  jobId: number;
  topicId: number;
  candidate: Candidate;
  onSaved: (candidate: Candidate) => void;
  onDiscard: () => void;
}) {
  return (
    <ItemEditor
      key={candidate.id}
      item={asItem(candidate, topicId)}
      excludeItemId={null}
      savedMessage="Đã lưu bản nháp"
      onDiscard={onDiscard}
      saveOverride={async ({ level, content }) => {
        const next = await adminApi.patchCandidate(jobId, candidate.id, { level, content });
        return next as unknown as AdminItem;
      }}
      onSaved={(next) => onSaved(next as unknown as Candidate)}
    />
  );
}
