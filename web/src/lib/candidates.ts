import type { CommitBody } from "../api/types";
import type { Level } from "./levels";

export interface CandidateDraft {
  level: Level;
  content: Record<string, unknown>;
}

type CommitItem = CommitBody["items"][number];

/**
 * Footer "Lưu N câu" commits candidates from the server, but the editor keeps
 * unsaved edits in memory. Carry those drafts in the payload so an edit made
 * and not PATCHed is not silently dropped.
 */
export function buildCommitItems(
  candidates: readonly { id: number }[],
  selected: ReadonlySet<number>,
  forced: ReadonlySet<number>,
  drafts: ReadonlyMap<number, CandidateDraft>,
): CommitItem[] {
  return candidates.map((candidate) => {
    const draft = drafts.get(candidate.id);
    return {
      candidate_id: candidate.id,
      include: selected.has(candidate.id),
      force: forced.has(candidate.id),
      ...(draft ? { level: draft.level, content: draft.content } : {}),
    };
  });
}
